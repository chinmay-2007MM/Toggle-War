import crypto from 'node:crypto';
import {
  getFeatureStateInEnvironment,
  listFlagsmithEnvironments,
  listFlagsmithFeatures,
} from './flagsmithService.js';

const ALLOWED_PROPOSAL_OPERATIONS = new Set([
  'CREATE_FEATURE_DISABLED',
  'ENABLE_FEATURE',
  'DISABLE_FEATURE',
]);

const FEATURE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/;

export class ProposalValidationError extends Error {
  constructor(message, code = 'PROPOSAL_VALIDATION_ERROR', statusCode = 400, extra = {}) {
    super(message);
    this.name = 'ProposalValidationError';
    this.code = code;
    this.statusCode = statusCode;
    Object.assign(this, extra);
  }
}

/**
 * Creates a validated, evidence-backed release proposal linked to a Codebase Time Machine
 * impact analysis. Never executes writes and never permits Production proposals in Phase 4B.
 */
export async function createReleaseProposal(session, input, deps = {}) {
  const {
    impactAnalysisId,
    operation,
    featureName,
    featureId,
    projectId,
    environmentId,
    reason,
  } = input || {};

  if (!ALLOWED_PROPOSAL_OPERATIONS.has(operation)) {
    throw new ProposalValidationError(
      'Invalid operation. Allowed operations: CREATE_FEATURE_DISABLED, ENABLE_FEATURE, DISABLE_FEATURE.',
      'INVALID_PROPOSAL_OPERATION',
      400
    );
  }

  if (typeof reason !== 'string' || !reason.trim()) {
    throw new ProposalValidationError(
      'A non-empty reason is required for a release proposal.',
      'INVALID_PROPOSAL_REASON',
      400
    );
  }

  const impactAnalysis = session.impactAnalyses?.get(impactAnalysisId);
  if (!impactAnalysis || impactAnalysis.repositoryId !== session.id) {
    throw new ProposalValidationError(
      'Referenced Codebase Time Machine impact analysis was not found for this repository session.',
      'IMPACT_ANALYSIS_NOT_FOUND',
      404
    );
  }

  if (!projectId) {
    throw new ProposalValidationError('projectId is required.', 'INVALID_PROJECT_ID', 400);
  }
  if (!environmentId) {
    throw new ProposalValidationError('environmentId is required.', 'INVALID_ENVIRONMENT_ID', 400);
  }

  // Validate environment belongs to project and is NOT Production
  const environments = await listFlagsmithEnvironments(projectId, deps);
  const targetEnv = environments.find((e) => String(e.id) === String(environmentId));
  if (!targetEnv) {
    throw new ProposalValidationError(
      `Environment #${environmentId} does not belong to project #${projectId}.`,
      'ENVIRONMENT_NOT_FOUND',
      404
    );
  }

  if (targetEnv.name.trim().toLowerCase() === 'production') {
    throw new ProposalValidationError(
      'Production release proposals are blocked in Phase 4B. Only Development proposals are permitted.',
      'PRODUCTION_PROPOSAL_FORBIDDEN',
      403
    );
  }

  const projectFeatures = await listFlagsmithFeatures(projectId, deps);

  let resolvedFeatureId = null;
  let resolvedFeatureName = '';
  let expectedCurrentState = null;
  let desiredState = false;

  if (operation === 'CREATE_FEATURE_DISABLED') {
    const cleanName = typeof featureName === 'string' ? featureName.trim() : '';
    if (!FEATURE_NAME_REGEX.test(cleanName)) {
      throw new ProposalValidationError(
        'Invalid feature name. Use 1-100 characters: letters, numbers, "_", "-", "." starting with alphanumeric.',
        'INVALID_FEATURE_NAME',
        400
      );
    }

    const duplicate = projectFeatures.find(
      (f) => f.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new ProposalValidationError(
        `Feature "${duplicate.name}" already exists in project #${projectId}.`,
        'DUPLICATE_FEATURE',
        409
      );
    }

    resolvedFeatureName = cleanName;
    desiredState = false; // Mandatory initially disabled
  } else {
    // ENABLE_FEATURE or DISABLE_FEATURE
    let matchedFeature = null;
    if (featureId !== undefined && featureId !== null && featureId !== '') {
      matchedFeature = projectFeatures.find((f) => String(f.id) === String(featureId));
    } else if (typeof featureName === 'string' && featureName.trim()) {
      const cleanName = featureName.trim().toLowerCase();
      const matches = projectFeatures.filter(
        (f) => f.name.toLowerCase() === cleanName || f.name.toLowerCase().includes(cleanName)
      );
      if (matches.length > 1) {
        const exact = matches.find((f) => f.name.toLowerCase() === cleanName);
        if (exact) {
          matchedFeature = exact;
        } else {
          throw new ProposalValidationError(
            'Multiple matching Flagsmith features found. Select an exact featureId.',
            'AMBIGUOUS_FEATURE',
            409,
            {
              candidates: matches.map((m) => ({ id: m.id, name: m.name })),
            }
          );
        }
      } else if (matches.length === 1) {
        matchedFeature = matches[0];
      }
    }

    if (!matchedFeature) {
      throw new ProposalValidationError(
        'Target Flagsmith feature was not found in the selected project.',
        'FEATURE_NOT_FOUND',
        404
      );
    }

    const liveState = await getFeatureStateInEnvironment(
      matchedFeature.id,
      targetEnv.id,
      deps
    );

    if (operation === 'ENABLE_FEATURE' && liveState.enabled === true) {
      throw new ProposalValidationError(
        `Feature "${matchedFeature.name}" is already enabled in ${targetEnv.name}.`,
        'REDUNDANT_ENABLE_PROPOSAL',
        409
      );
    }

    if (operation === 'DISABLE_FEATURE' && liveState.enabled === false) {
      throw new ProposalValidationError(
        `Feature "${matchedFeature.name}" is already disabled in ${targetEnv.name}.`,
        'REDUNDANT_DISABLE_PROPOSAL',
        409
      );
    }

    resolvedFeatureId = matchedFeature.id;
    resolvedFeatureName = matchedFeature.name;
    expectedCurrentState = liveState.enabled;
    desiredState = operation === 'ENABLE_FEATURE';
  }

  const affectedFiles = [
    impactAnalysis.target.relativePath,
    ...impactAnalysis.directDependents.map((d) => d.relativePath),
    ...impactAnalysis.indirectDependents.map((d) => d.relativePath),
  ].filter(Boolean);

  const proposal = {
    proposalId: crypto.randomUUID(),
    repositoryId: session.id,
    impactAnalysisId: impactAnalysis.analysisId,
    operation,
    featureName: resolvedFeatureName,
    featureId: resolvedFeatureId,
    projectId: Number(projectId),
    environmentId: targetEnv.id,
    environmentName: targetEnv.name,
    expectedCurrentState,
    desiredState,
    reason: reason.trim(),
    affectedFiles: Array.from(new Set(affectedFiles)),
    affectedRoutes: impactAnalysis.affectedRoutes.map((r) => ({
      label: r.label,
      relativePath: r.relativePath,
      line: r.startLine,
    })),
    relatedTraces: impactAnalysis.relatedTraces.map((t) => ({
      traceId: t.traceId,
      entryPoint: t.entryPoint,
      exitPoint: t.exitPoint,
    })),
    riskLevel: impactAnalysis.riskAssessment.level,
    riskScore: impactAnalysis.riskAssessment.score,
    riskObservations: impactAnalysis.riskAssessment.factors,
    evidence: impactAnalysis.evidence.slice(0, 15),
    createdAt: new Date().toISOString(),
    status: 'AWAITING_APPROVAL',
  };

  proposal.snapshotHash = computeProposalSnapshotHash(proposal);
  return proposal;
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a deterministic SHA-256 hash of the immutable canonical proposal snapshot.
 */
export function computeProposalSnapshotHash(proposal) {
  const snapshot = {
    proposalId: proposal.proposalId,
    repositoryId: proposal.repositoryId,
    impactAnalysisId: proposal.impactAnalysisId,
    operation: proposal.operation,
    featureName: proposal.featureName,
    featureId: proposal.featureId ?? null,
    projectId: proposal.projectId,
    environmentId: proposal.environmentId,
    environmentName: proposal.environmentName,
    expectedCurrentState: proposal.expectedCurrentState ?? null,
    desiredState: proposal.desiredState,
    riskLevel: proposal.riskLevel,
    riskScore: proposal.riskScore,
    affectedFiles: proposal.affectedFiles || [],
    affectedRoutes: proposal.affectedRoutes || [],
    relatedTraces: proposal.relatedTraces || [],
    evidence: proposal.evidence || [],
    reason: proposal.reason,
  };

  const serialized = JSON.stringify(canonicalize(snapshot));
  return crypto.createHash('sha256').update(serialized).digest('hex');
}
