import crypto from 'node:crypto';
import { env } from '../config/env.js';
import {
  ApprovalSecurityError,
  consumeApproval,
  validateApproval,
} from './featureApprovalService.js';
import {
  createProjectFeatureDisabled,
  getFeatureStateInEnvironment,
  getFlagsmithFeature,
  listFlagsmithFeatures,
  setFeatureStateInEnvironment,
} from './flagsmithService.js';
import { saveReleaseExecutionToSession } from './sessionStore.js';

const ALLOWED_OPERATIONS = new Set([
  'CREATE_FEATURE_DISABLED',
  'ENABLE_FEATURE',
  'DISABLE_FEATURE',
]);

export class ReleaseExecutionError extends Error {
  constructor(message, code = 'RELEASE_EXECUTION_ERROR', statusCode = 400, execution = null) {
    super(message);
    this.name = 'ReleaseExecutionError';
    this.code = code;
    this.statusCode = statusCode;
    this.execution = execution;
  }
}

function assertDevelopmentOnlyTarget(proposal, deps = {}) {
  const productionEnvId = deps.productionEnvId ?? env.flagsmith.productionEnvironmentId;
  const envName = String(proposal.environmentName || '').trim().toLowerCase();
  if (envName === 'production' || Number(proposal.environmentId) === Number(productionEnvId)) {
    throw new ReleaseExecutionError(
      'Production environment writes are strictly forbidden.',
      'REJECTED_PRODUCTION_ENVIRONMENT',
      403
    );
  }

  const allowedProjectId = deps.allowedProjectId ?? env.flagsmith.allowedProjectId;
  const allowedDevEnvId = deps.allowedDevEnvId ?? env.flagsmith.devEnvironmentId;

  if (Number(proposal.projectId) !== Number(allowedProjectId)) {
    throw new ReleaseExecutionError(
      `Execution restricted to configured Flagsmith project #${allowedProjectId}.`,
      'REJECTED_INVALID_PROJECT',
      403
    );
  }

  if (Number(proposal.environmentId) !== Number(allowedDevEnvId)) {
    throw new ReleaseExecutionError(
      `Execution restricted to Development environment #${allowedDevEnvId}.`,
      'REJECTED_INVALID_ENVIRONMENT',
      403
    );
  }
}

export async function createDisabledFeature(proposal, deps = {}) {
  const created = await createProjectFeatureDisabled(
    proposal.projectId,
    {
      name: proposal.featureName,
      description: proposal.reason,
    },
    deps
  );

  // Ensure Development environment state is explicitly disabled
  const devState = await getFeatureStateInEnvironment(created.id, proposal.environmentId, deps);
  if (devState.enabled !== false) {
    await setFeatureStateInEnvironment(created.id, proposal.environmentId, false, deps);
  }

  return created.id;
}

export async function enableExistingFeature(proposal, deps = {}) {
  await setFeatureStateInEnvironment(proposal.featureId, proposal.environmentId, true, deps);
  return proposal.featureId;
}

export async function disableExistingFeature(proposal, deps = {}) {
  await setFeatureStateInEnvironment(proposal.featureId, proposal.environmentId, false, deps);
  return proposal.featureId;
}

/**
 * Mandatory read-after-write verification against Flagsmith Management API.
 */
export async function verifyExecutionResult(proposal, targetFeatureId, deps = {}) {
  const verificationTimestamp = new Date().toISOString();

  if (proposal.operation === 'CREATE_FEATURE_DISABLED') {
    const feature = await getFlagsmithFeature(proposal.projectId, targetFeatureId, deps);
    if (!feature || Number(feature.projectId) !== Number(proposal.projectId)) {
      return {
        verified: false,
        verifiedActualState: null,
        verificationTimestamp,
        reason: 'Created feature could not be verified in the expected project.',
      };
    }

    const devState = await getFeatureStateInEnvironment(
      targetFeatureId,
      proposal.environmentId,
      deps
    );
    const verified =
      Number(devState.projectId) === Number(proposal.projectId) &&
      Number(devState.environmentId) === Number(proposal.environmentId) &&
      devState.enabled === false;

    return {
      verified,
      verifiedActualState: devState.enabled,
      verificationTimestamp,
      reason: verified
        ? 'Verified feature exists in project and is disabled in Development.'
        : `Expected disabled (false) in Development, but read back ${devState.enabled}.`,
    };
  }

  const devState = await getFeatureStateInEnvironment(
    targetFeatureId,
    proposal.environmentId,
    deps
  );
  const verified =
    Number(devState.projectId) === Number(proposal.projectId) &&
    Number(devState.environmentId) === Number(proposal.environmentId) &&
    devState.enabled === proposal.desiredState;

  return {
    verified,
    verifiedActualState: devState.enabled,
    verificationTimestamp,
    reason: verified
      ? `Verified Development state is ${devState.enabled ? 'ENABLED' : 'DISABLED'}.`
      : `Expected ${proposal.desiredState}, but read back ${devState.enabled}.`,
  };
}

/**
 * Executes an explicitly approved release proposal against Flagsmith Management API,
 * atomically consumes the single-use approval token before writing, and performs
 * mandatory read-after-write verification.
 */
export async function executeApprovedProposal(session, proposalId, approvalToken, deps = {}) {
  const proposal = session.releaseProposals?.get(proposalId);
  if (!proposal || proposal.repositoryId !== session.id) {
    throw new ReleaseExecutionError(
      'Release proposal not found for this repository session.',
      'PROPOSAL_NOT_FOUND',
      404
    );
  }

  if (!ALLOWED_OPERATIONS.has(proposal.operation)) {
    throw new ReleaseExecutionError(
      'Proposal operation is not in the permitted allowlist.',
      'INVALID_PROPOSAL_OPERATION',
      400
    );
  }

  assertDevelopmentOnlyTarget(proposal, deps);

  // Validate token, bindings, snapshot hash, and expiry BEFORE touching Flagsmith
  let approvalView;
  try {
    const validated = validateApproval(
      session,
      proposalId,
      approvalToken,
      {
        proposalId: proposal.proposalId,
        operation: proposal.operation,
        featureName: proposal.featureName,
        featureId: proposal.featureId,
        projectId: proposal.projectId,
        environmentId: proposal.environmentId,
        desiredState: proposal.desiredState,
      },
      deps
    );
    approvalView = validated.approval;
  } catch (err) {
    if (err instanceof ApprovalSecurityError) {
      const mappedCode =
        err.code === 'APPROVAL_EXPIRED'
          ? 'REJECTED_EXPIRED_APPROVAL'
          : 'REJECTED_INVALID_APPROVAL';
      throw new ReleaseExecutionError(err.message, mappedCode, err.statusCode);
    }
    throw err;
  }

  // Fresh stale-state check BEFORE consuming token or writing
  if (proposal.operation === 'CREATE_FEATURE_DISABLED') {
    const features = await listFlagsmithFeatures(proposal.projectId, deps);
    const dup = features.find(
      (f) => f.name.toLowerCase() === proposal.featureName.toLowerCase()
    );
    if (dup) {
      throw new ReleaseExecutionError(
        `Stale state: feature "${dup.name}" already exists in project #${proposal.projectId}.`,
        'REJECTED_STALE_STATE',
        409
      );
    }
  } else {
    const liveState = await getFeatureStateInEnvironment(
      proposal.featureId,
      proposal.environmentId,
      deps
    );
    if (liveState.enabled !== proposal.expectedCurrentState) {
      throw new ReleaseExecutionError(
        `Stale state: live Development state is ${liveState.enabled ? 'ENABLED' : 'DISABLED'}, expected ${proposal.expectedCurrentState ? 'ENABLED' : 'DISABLED'}.`,
        'REJECTED_STALE_STATE',
        409
      );
    }
  }

  // Atomically consume single-use approval token BEFORE performing remote write
  consumeApproval(
    session,
    proposalId,
    approvalToken,
    {
      proposalId: proposal.proposalId,
      operation: proposal.operation,
      featureName: proposal.featureName,
      featureId: proposal.featureId,
      projectId: proposal.projectId,
      environmentId: proposal.environmentId,
      desiredState: proposal.desiredState,
    },
    deps
  );

  const executionId = crypto.randomUUID();
  const executionStartedAt = new Date().toISOString();
  let targetFeatureId = proposal.featureId ?? null;

  try {
    if (proposal.operation === 'CREATE_FEATURE_DISABLED') {
      targetFeatureId = await createDisabledFeature(proposal, deps);
    } else if (proposal.operation === 'ENABLE_FEATURE') {
      targetFeatureId = await enableExistingFeature(proposal, deps);
    } else if (proposal.operation === 'DISABLE_FEATURE') {
      targetFeatureId = await disableExistingFeature(proposal, deps);
    }
  } catch (err) {
    // Token remains CONSUMED; never restore or blindly retry
    const executionFinishedAt = new Date().toISOString();
    let status = 'FAILED';
    let verifiedActualState = null;

    if (err?.code === 'FLAGSMITH_TIMEOUT') {
      status = 'EXECUTION_OUTCOME_UNKNOWN';
      // Perform safe read-only check on timeout
      try {
        if (proposal.operation === 'CREATE_FEATURE_DISABLED') {
          const features = await listFlagsmithFeatures(proposal.projectId, deps);
          const maybeCreated = features.find(
            (f) => f.name.toLowerCase() === proposal.featureName.toLowerCase()
          );
          if (maybeCreated) {
            targetFeatureId = maybeCreated.id;
            const st = await getFeatureStateInEnvironment(
              maybeCreated.id,
              proposal.environmentId,
              deps
            );
            verifiedActualState = st.enabled;
          }
        } else {
          const st = await getFeatureStateInEnvironment(
            proposal.featureId,
            proposal.environmentId,
            deps
          );
          verifiedActualState = st.enabled;
        }
      } catch {
        // Leave verifiedActualState as null if read-back also fails
      }
    }

    const failedRecord = {
      executionId,
      proposalId: proposal.proposalId,
      repositoryId: session.id,
      impactAnalysisId: proposal.impactAnalysisId,
      featureId: targetFeatureId,
      featureName: proposal.featureName,
      projectId: proposal.projectId,
      environmentId: proposal.environmentId,
      operation: proposal.operation,
      expectedPreviousState: proposal.expectedCurrentState,
      requestedState: proposal.desiredState,
      verifiedActualState,
      approvalTimestamp: approvalView.approvedAt,
      executionStartedAt,
      executionFinishedAt,
      verificationTimestamp: null,
      status,
      safeErrorMessage: err?.message || 'Flagsmith write failed.',
    };

    saveReleaseExecutionToSession(session.id, failedRecord);
    return failedRecord;
  }

  const executionFinishedAt = new Date().toISOString();

  // Mandatory read-after-write verification
  let verification;
  try {
    verification = await verifyExecutionResult(proposal, targetFeatureId, deps);
  } catch (err) {
    const unverifiedRecord = {
      executionId,
      proposalId: proposal.proposalId,
      repositoryId: session.id,
      impactAnalysisId: proposal.impactAnalysisId,
      featureId: targetFeatureId,
      featureName: proposal.featureName,
      projectId: proposal.projectId,
      environmentId: proposal.environmentId,
      operation: proposal.operation,
      expectedPreviousState: proposal.expectedCurrentState,
      requestedState: proposal.desiredState,
      verifiedActualState: null,
      approvalTimestamp: approvalView.approvedAt,
      executionStartedAt,
      executionFinishedAt,
      verificationTimestamp: new Date().toISOString(),
      status: 'VERIFICATION_FAILED',
      safeErrorMessage: err?.message || 'Read-after-write verification failed.',
    };
    saveReleaseExecutionToSession(session.id, unverifiedRecord);
    return unverifiedRecord;
  }

  const record = {
    executionId,
    proposalId: proposal.proposalId,
    repositoryId: session.id,
    impactAnalysisId: proposal.impactAnalysisId,
    featureId: targetFeatureId,
    featureName: proposal.featureName,
    projectId: proposal.projectId,
    environmentId: proposal.environmentId,
    operation: proposal.operation,
    expectedPreviousState: proposal.expectedCurrentState,
    requestedState: proposal.desiredState,
    verifiedActualState: verification.verifiedActualState,
    approvalTimestamp: approvalView.approvedAt,
    executionStartedAt,
    executionFinishedAt,
    verificationTimestamp: verification.verificationTimestamp,
    status: verification.verified ? 'SUCCESS' : 'VERIFICATION_FAILED',
    safeErrorMessage: verification.verified ? null : verification.reason,
    verificationNotice:
      'Management API configuration state verified. Note: SDK-evaluated user state may still vary based on segments, identities, or overrides.',
  };

  saveReleaseExecutionToSession(session.id, record);
  return record;
}
