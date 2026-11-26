import crypto from 'node:crypto';
import { computeProposalSnapshotHash } from './featureProposalService.js';
import {
  getFeatureStateInEnvironment,
  listFlagsmithFeatures,
} from './flagsmithService.js';

const DEFAULT_APPROVAL_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ALLOWED_OPERATIONS = new Set([
  'CREATE_FEATURE_DISABLED',
  'ENABLE_FEATURE',
  'DISABLE_FEATURE',
]);

// Race-condition guards for concurrent approve/consume requests
const inFlightApprovals = new Set();
const inFlightConsumptions = new Set();

export class ApprovalSecurityError extends Error {
  constructor(message, code = 'APPROVAL_SECURITY_ERROR', statusCode = 403) {
    super(message);
    this.name = 'ApprovalSecurityError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function timingSafeEqualHex(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string' || hexA.length !== hexB.length) {
    return false;
  }
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function toSafeApprovalView(record, now = Date.now()) {
  if (!record) return null;
  const expiresMs = Date.parse(record.expiresAt);
  const remainingSeconds =
    record.status === 'APPROVED'
      ? Math.max(0, Math.floor((expiresMs - now) / 1000))
      : 0;

  return {
    approvalId: record.approvalId,
    proposalId: record.proposalId,
    repositoryId: record.repositoryId,
    operation: record.operation,
    featureName: record.featureName,
    featureId: record.featureId,
    projectId: record.projectId,
    environmentId: record.environmentId,
    desiredState: record.desiredState,
    expectedCurrentState: record.expectedCurrentState,
    status: record.status,
    approvedAt: record.approvedAt,
    expiresAt: record.expiresAt,
    consumedAt: record.consumedAt,
    invalidatedAt: record.invalidatedAt,
    invalidationReason: record.invalidationReason || null,
    remainingSeconds,
  };
}

function syncApprovalLifecycle(session, proposal, record, now = Date.now()) {
  if (!record || record.status !== 'APPROVED') {
    return;
  }

  const currentSnapshotHash = computeProposalSnapshotHash(proposal);
  if (!timingSafeEqualHex(currentSnapshotHash, record.snapshotHash)) {
    record.status = 'INVALIDATED';
    record.invalidatedAt = new Date(now).toISOString();
    record.invalidationReason = 'Proposal was modified after approval.';
    proposal.status = 'INVALIDATED';
    return;
  }

  if (now >= Date.parse(record.expiresAt)) {
    record.status = 'EXPIRED';
    proposal.status = 'EXPIRED';
  }
}

/**
 * Issues a short-lived, single-use, proposal-bound cryptographic approval token.
 * Performs fresh read-only Flagsmith stale-state checks before issuing approval.
 * Never performs any Flagsmith write operation.
 */
export async function createApproval(session, proposalId, deps = {}) {
  const lockKey = `${session.id}:${proposalId}`;
  if (inFlightApprovals.has(lockKey)) {
    throw new ApprovalSecurityError(
      'An approval request for this proposal is already in progress.',
      'CONCURRENT_APPROVAL_REJECTED',
      409
    );
  }

  inFlightApprovals.add(lockKey);
  try {
    const proposal = session.releaseProposals?.get(proposalId);
    if (!proposal || proposal.repositoryId !== session.id) {
      throw new ApprovalSecurityError(
        'Release proposal not found for this repository session.',
        'PROPOSAL_NOT_FOUND',
        404
      );
    }

    if (!ALLOWED_OPERATIONS.has(proposal.operation)) {
      throw new ApprovalSecurityError(
        'Proposal operation is not in the permitted allowlist.',
        'INVALID_PROPOSAL_OPERATION',
        400
      );
    }

    if (String(proposal.environmentName || '').trim().toLowerCase() === 'production') {
      throw new ApprovalSecurityError(
        'Production proposals cannot be approved.',
        'PRODUCTION_APPROVAL_FORBIDDEN',
        403
      );
    }

    if (proposal.status !== 'AWAITING_APPROVAL') {
      throw new ApprovalSecurityError(
        `Proposal cannot be approved in state "${proposal.status}".`,
        'INVALID_APPROVAL_STATE_TRANSITION',
        409
      );
    }

    const existingApproval = session.releaseApprovals?.get(proposalId);
    if (existingApproval) {
      throw new ApprovalSecurityError(
        'Proposal has already been processed for approval.',
        'DUPLICATE_APPROVAL_REJECTED',
        409
      );
    }

    // Verify proposal integrity against its immutable snapshot hash
    const recomputedHash = computeProposalSnapshotHash(proposal);
    if (!timingSafeEqualHex(recomputedHash, proposal.snapshotHash)) {
      proposal.status = 'INVALIDATED';
      throw new ApprovalSecurityError(
        'Proposal snapshot integrity check failed; proposal was modified.',
        'PROPOSAL_MODIFIED',
        409
      );
    }

    // Fresh read-only Flagsmith stale-state check (never writes)
    if (proposal.operation === 'CREATE_FEATURE_DISABLED') {
      const features = await listFlagsmithFeatures(proposal.projectId, deps);
      const dup = features.find(
        (f) => f.name.toLowerCase() === proposal.featureName.toLowerCase()
      );
      if (dup) {
        proposal.status = 'REJECTED';
        throw new ApprovalSecurityError(
          `Feature "${dup.name}" already exists in Flagsmith. Refresh and create a new proposal.`,
          'STALE_STATE_DUPLICATE_FEATURE',
          409
        );
      }
    } else {
      const expected = proposal.operation === 'ENABLE_FEATURE' ? false : true;
      if (proposal.expectedCurrentState !== expected) {
        proposal.status = 'REJECTED';
        throw new ApprovalSecurityError(
          `Proposal expected state (${proposal.expectedCurrentState}) is invalid for ${proposal.operation}.`,
          'INVALID_EXPECTED_STATE',
          409
        );
      }

      const liveState = await getFeatureStateInEnvironment(
        proposal.featureId,
        proposal.environmentId,
        deps
      );
      if (liveState.enabled !== proposal.expectedCurrentState) {
        proposal.status = 'REJECTED';
        throw new ApprovalSecurityError(
          `Stale state detected: live Flagsmith state is ${liveState.enabled ? 'ENABLED' : 'DISABLED'}, expected ${proposal.expectedCurrentState ? 'ENABLED' : 'DISABLED'}.`,
          'STALE_STATE_DETECTED',
          409
        );
      }
    }

    const now = deps.now ?? Date.now();
    const ttlMs = deps.ttlMs ?? DEFAULT_APPROVAL_TTL_MS;
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);

    const record = {
      approvalId: crypto.randomUUID(),
      proposalId: proposal.proposalId,
      repositoryId: session.id,
      tokenHash,
      snapshotHash: recomputedHash,
      operation: proposal.operation,
      featureName: proposal.featureName,
      featureId: proposal.featureId ?? null,
      projectId: proposal.projectId,
      environmentId: proposal.environmentId,
      desiredState: proposal.desiredState,
      expectedCurrentState: proposal.expectedCurrentState ?? null,
      status: 'APPROVED',
      approvedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlMs).toISOString(),
      consumedAt: null,
      invalidatedAt: null,
      invalidationReason: null,
    };

    session.releaseApprovals.set(proposalId, record);
    proposal.status = 'APPROVED';

    return {
      approval: toSafeApprovalView(record, now),
      approvalToken: rawToken,
      notice:
        'APPROVED — READY FOR SECURE EXECUTION. Approval alone does not modify Flagsmith.',
    };
  } finally {
    inFlightApprovals.delete(lockKey);
  }
}

/**
 * Validates a raw approval token against the stored hash, expiry, proposal snapshot,
 * and all bound proposal fields. Does not consume the token.
 */
export function validateApproval(session, proposalId, rawToken, expectedContext = {}, options = {}) {
  const now = options.now ?? Date.now();
  const proposal = session.releaseProposals?.get(proposalId);
  if (!proposal || proposal.repositoryId !== session.id) {
    throw new ApprovalSecurityError(
      'Release proposal not found for this repository session.',
      'PROPOSAL_NOT_FOUND',
      404
    );
  }

  const record = session.releaseApprovals?.get(proposalId);
  if (!record) {
    throw new ApprovalSecurityError(
      'No approval exists for this release proposal.',
      'APPROVAL_NOT_FOUND',
      404
    );
  }

  syncApprovalLifecycle(session, proposal, record, now);

  if (record.status === 'CONSUMED') {
    throw new ApprovalSecurityError(
      'Approval token has already been consumed.',
      'APPROVAL_ALREADY_CONSUMED',
      409
    );
  }
  if (record.status === 'INVALIDATED') {
    throw new ApprovalSecurityError(
      record.invalidationReason || 'Approval has been invalidated.',
      'APPROVAL_INVALIDATED',
      409
    );
  }
  if (record.status === 'EXPIRED') {
    throw new ApprovalSecurityError(
      'Approval token has expired.',
      'APPROVAL_EXPIRED',
      410
    );
  }
  if (record.status !== 'APPROVED') {
    throw new ApprovalSecurityError(
      `Approval is not active (status: ${record.status}).`,
      'INVALID_APPROVAL_STATE',
      409
    );
  }

  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new ApprovalSecurityError('Approval token is required.', 'INVALID_APPROVAL_TOKEN', 403);
  }

  const providedHash = sha256Hex(rawToken.trim());
  if (!timingSafeEqualHex(providedHash, record.tokenHash)) {
    throw new ApprovalSecurityError('Invalid approval token.', 'INVALID_APPROVAL_TOKEN', 403);
  }

  // Verify explicit bindings when provided
  const bindings = [
    ['proposalId', record.proposalId],
    ['operation', record.operation],
    ['featureName', record.featureName],
    ['featureId', record.featureId],
    ['projectId', record.projectId],
    ['environmentId', record.environmentId],
    ['desiredState', record.desiredState],
  ];

  for (const [key, expectedVal] of bindings) {
    if (expectedContext[key] !== undefined && expectedContext[key] !== expectedVal) {
      throw new ApprovalSecurityError(
        `Approval token binding mismatch on "${key}".`,
        'TOKEN_BINDING_MISMATCH',
        403
      );
    }
  }

  return {
    valid: true,
    approval: toSafeApprovalView(record, now),
  };
}

/**
 * Atomically validates and consumes a single-use approval token.
 */
export function consumeApproval(session, proposalId, rawToken, expectedContext = {}, options = {}) {
  const lockKey = `${session.id}:${proposalId}`;
  if (inFlightConsumptions.has(lockKey)) {
    throw new ApprovalSecurityError(
      'Approval token consumption is already in progress.',
      'CONCURRENT_CONSUMPTION_REJECTED',
      409
    );
  }

  inFlightConsumptions.add(lockKey);
  try {
    const now = options.now ?? Date.now();
    validateApproval(session, proposalId, rawToken, expectedContext, { now });

    const proposal = session.releaseProposals.get(proposalId);
    const record = session.releaseApprovals.get(proposalId);

    record.status = 'CONSUMED';
    record.consumedAt = new Date(now).toISOString();
    proposal.status = 'CONSUMED';

    return {
      consumed: true,
      approval: toSafeApprovalView(record, now),
    };
  } finally {
    inFlightConsumptions.delete(lockKey);
  }
}

/**
 * Explicitly invalidates an approval so it can never be consumed.
 */
export function invalidateApproval(
  session,
  proposalId,
  reason = 'Approval invalidated by developer.'
) {
  const proposal = session.releaseProposals?.get(proposalId);
  if (!proposal || proposal.repositoryId !== session.id) {
    throw new ApprovalSecurityError(
      'Release proposal not found for this repository session.',
      'PROPOSAL_NOT_FOUND',
      404
    );
  }

  const record = session.releaseApprovals?.get(proposalId);
  if (!record) {
    throw new ApprovalSecurityError(
      'No approval exists for this release proposal.',
      'APPROVAL_NOT_FOUND',
      404
    );
  }

  if (record.status === 'CONSUMED') {
    throw new ApprovalSecurityError(
      'Cannot invalidate an approval that has already been consumed.',
      'APPROVAL_ALREADY_CONSUMED',
      409
    );
  }

  const now = Date.now();
  record.status = 'INVALIDATED';
  record.invalidatedAt = new Date(now).toISOString();
  record.invalidationReason = reason;
  proposal.status = 'INVALIDATED';

  return toSafeApprovalView(record, now);
}

/**
 * Returns the current approval lifecycle status for a proposal (never exposes hashes or raw tokens).
 */
export function getApprovalStatus(session, proposalId, now = Date.now()) {
  const proposal = session.releaseProposals?.get(proposalId);
  if (!proposal || proposal.repositoryId !== session.id) {
    throw new ApprovalSecurityError(
      'Release proposal not found for this repository session.',
      'PROPOSAL_NOT_FOUND',
      404
    );
  }

  const record = session.releaseApprovals?.get(proposalId);
  if (!record) {
    return {
      proposalId: proposal.proposalId,
      repositoryId: session.id,
      status: proposal.status,
      approvalId: null,
      approvedAt: null,
      expiresAt: null,
      consumedAt: null,
      invalidatedAt: null,
      remainingSeconds: 0,
    };
  }

  syncApprovalLifecycle(session, proposal, record, now);
  return toSafeApprovalView(record, now);
}
