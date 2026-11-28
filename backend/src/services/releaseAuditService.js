const EVENT_PRIORITY = {
  EXECUTION_VERIFIED: 7,
  EXECUTION_SUCCEEDED: 6,
  EXECUTION_FAILED: 6,
  EXECUTION_OUTCOME_UNKNOWN: 6,
  APPROVAL_INVALIDATED: 5,
  APPROVAL_EXPIRED: 4,
  APPROVAL_GRANTED: 3,
  PROPOSAL_CREATED: 2,
};

function toTimestampMs(isoString) {
  if (!isoString) return 0;
  const parsed = Date.parse(isoString);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function resolveEnvironmentName(session, proposalId, fallback = 'Development') {
  const proposal = session?.releaseProposals?.get(proposalId);
  return proposal?.environmentName || fallback;
}

function buildProposalEvents(session) {
  const events = [];
  const proposals = session?.releaseProposals
    ? Array.from(session.releaseProposals.values())
    : [];

  for (const proposal of proposals) {
    const envName = proposal.environmentName || 'Development';
    events.push({
      eventId: `PROPOSAL_CREATED-${proposal.proposalId}`,
      eventType: 'PROPOSAL_CREATED',
      category: 'PROPOSAL',
      timestamp: proposal.createdAt,
      status: 'CREATED',
      title: 'Release proposal created',
      summary: `${proposal.operation} on ${proposal.featureName} (${envName})`,
      repositoryId: proposal.repositoryId,
      proposalId: proposal.proposalId,
      impactAnalysisId: proposal.impactAnalysisId || null,
      featureId: proposal.featureId ?? null,
      featureName: proposal.featureName,
      operation: proposal.operation,
      projectId: proposal.projectId,
      environmentId: proposal.environmentId,
      environmentName: envName,
      details: {
        expectedCurrentState: proposal.expectedCurrentState ?? null,
        desiredState: proposal.desiredState ?? null,
        reason: proposal.reason || null,
        riskLevel: proposal.riskLevel || null,
        riskScore: proposal.riskScore ?? null,
        affectedFilesCount: Array.isArray(proposal.affectedFiles)
          ? proposal.affectedFiles.length
          : 0,
        affectedRoutesCount: Array.isArray(proposal.affectedRoutes)
          ? proposal.affectedRoutes.length
          : 0,
        proposalStatus: proposal.status || 'PENDING_APPROVAL',
      },
    });
  }

  return events;
}

function buildApprovalEvents(session, nowMs = Date.now()) {
  const events = [];
  const approvals = session?.releaseApprovals
    ? Array.from(session.releaseApprovals.values())
    : [];

  for (const approval of approvals) {
    const envName = resolveEnvironmentName(session, approval.proposalId);

    if (approval.approvedAt) {
      events.push({
        eventId: `APPROVAL_GRANTED-${approval.proposalId}-${approval.approvalId}`,
        eventType: 'APPROVAL_GRANTED',
        category: 'APPROVAL',
        timestamp: approval.approvedAt,
        status: 'APPROVED',
        title: 'Human approval granted',
        summary: `Approved ${approval.operation} for ${approval.featureName} (${envName})`,
        repositoryId: approval.repositoryId,
        proposalId: approval.proposalId,
        approvalId: approval.approvalId,
        featureId: approval.featureId ?? null,
        featureName: approval.featureName,
        operation: approval.operation,
        projectId: approval.projectId,
        environmentId: approval.environmentId,
        environmentName: envName,
        details: {
          expiresAt: approval.expiresAt || null,
          expectedCurrentState: approval.expectedCurrentState ?? null,
          desiredState: approval.desiredState ?? null,
          consumedAt: approval.consumedAt || null,
          approvalStatus: approval.status,
        },
      });
    }

    const isExpired =
      approval.status === 'EXPIRED' ||
      (approval.status === 'APPROVED' &&
        approval.expiresAt &&
        nowMs >= toTimestampMs(approval.expiresAt));

    if (isExpired) {
      events.push({
        eventId: `APPROVAL_EXPIRED-${approval.proposalId}-${approval.approvalId}`,
        eventType: 'APPROVAL_EXPIRED',
        category: 'APPROVAL',
        timestamp: approval.expiresAt || approval.approvedAt,
        status: 'EXPIRED',
        title: 'Approval token expired',
        summary: `Approval for ${approval.featureName} expired before execution`,
        repositoryId: approval.repositoryId,
        proposalId: approval.proposalId,
        approvalId: approval.approvalId,
        featureId: approval.featureId ?? null,
        featureName: approval.featureName,
        operation: approval.operation,
        projectId: approval.projectId,
        environmentId: approval.environmentId,
        environmentName: envName,
        details: {
          expiresAt: approval.expiresAt || null,
          expectedCurrentState: approval.expectedCurrentState ?? null,
          desiredState: approval.desiredState ?? null,
        },
      });
    }

    if (approval.status === 'INVALIDATED' || approval.invalidatedAt) {
      events.push({
        eventId: `APPROVAL_INVALIDATED-${approval.proposalId}-${approval.approvalId}`,
        eventType: 'APPROVAL_INVALIDATED',
        category: 'APPROVAL',
        timestamp: approval.invalidatedAt || approval.approvedAt,
        status: 'INVALIDATED',
        title: 'Approval invalidated',
        summary:
          approval.invalidationReason ||
          `Approval for ${approval.featureName} was invalidated`,
        repositoryId: approval.repositoryId,
        proposalId: approval.proposalId,
        approvalId: approval.approvalId,
        featureId: approval.featureId ?? null,
        featureName: approval.featureName,
        operation: approval.operation,
        projectId: approval.projectId,
        environmentId: approval.environmentId,
        environmentName: envName,
        details: {
          invalidationReason: approval.invalidationReason || null,
          invalidatedAt: approval.invalidatedAt || null,
          expectedCurrentState: approval.expectedCurrentState ?? null,
          desiredState: approval.desiredState ?? null,
        },
      });
    }
  }

  return events;
}

function buildExecutionEvents(session) {
  const events = [];
  const executions = session?.releaseExecutions
    ? Array.from(session.releaseExecutions.values())
    : [];

  for (const execution of executions) {
    const envName = resolveEnvironmentName(session, execution.proposalId);

    let eventType = 'EXECUTION_FAILED';
    let title = 'Feature release failed';
    let summary = `${execution.operation} failed for ${execution.featureName} (${envName})`;

    if (execution.status === 'SUCCESS') {
      eventType = 'EXECUTION_SUCCEEDED';
      title = 'Feature release executed';
      summary = `${execution.operation} applied on ${execution.featureName} (${envName})`;
    } else if (execution.status === 'OUTCOME_UNKNOWN') {
      eventType = 'EXECUTION_OUTCOME_UNKNOWN';
      title = 'Release outcome unknown';
      summary = `${execution.operation} sent for ${execution.featureName}, but post-write verification was inconclusive`;
    }

    const baseDetails = {
      expectedPreviousState: execution.expectedPreviousState ?? null,
      requestedState: execution.requestedState ?? null,
      verifiedActualState: execution.verifiedActualState ?? null,
      approvalTimestamp: execution.approvalTimestamp || null,
      executionStartedAt: execution.executionStartedAt || null,
      executionFinishedAt: execution.executionFinishedAt || null,
      verificationTimestamp: execution.verificationTimestamp || null,
      safeErrorMessage: execution.safeErrorMessage || null,
      verificationNotice: execution.verificationNotice || null,
    };

    events.push({
      eventId: `${eventType}-${execution.proposalId}-${execution.executionId}`,
      eventType,
      category: 'EXECUTION',
      timestamp: execution.executionFinishedAt || execution.executionStartedAt,
      status: execution.status,
      title,
      summary,
      repositoryId: execution.repositoryId,
      proposalId: execution.proposalId,
      executionId: execution.executionId,
      impactAnalysisId: execution.impactAnalysisId || null,
      featureId: execution.featureId ?? null,
      featureName: execution.featureName,
      operation: execution.operation,
      projectId: execution.projectId,
      environmentId: execution.environmentId,
      environmentName: envName,
      details: baseDetails,
    });

    if (execution.status === 'SUCCESS' && execution.verificationTimestamp) {
      events.push({
        eventId: `EXECUTION_VERIFIED-${execution.proposalId}-${execution.executionId}`,
        eventType: 'EXECUTION_VERIFIED',
        category: 'VERIFICATION',
        timestamp: execution.verificationTimestamp,
        status: 'VERIFIED',
        title: 'Read-after-write state verified',
        summary: `Flagsmith ${envName} confirmed ${execution.featureName} is ${
          execution.verifiedActualState === true ? 'ENABLED' : 'DISABLED'
        }`,
        repositoryId: execution.repositoryId,
        proposalId: execution.proposalId,
        executionId: execution.executionId,
        impactAnalysisId: execution.impactAnalysisId || null,
        featureId: execution.featureId ?? null,
        featureName: execution.featureName,
        operation: execution.operation,
        projectId: execution.projectId,
        environmentId: execution.environmentId,
        environmentName: envName,
        details: baseDetails,
      });
    }
  }

  return events;
}

function computeSummary(allEvents) {
  let succeededCount = 0;
  let failedCount = 0;
  let unknownCount = 0;
  let approvalCount = 0;
  let proposalCount = 0;
  let verifiedCount = 0;

  for (const event of allEvents) {
    if (event.eventType === 'EXECUTION_SUCCEEDED') succeededCount += 1;
    else if (event.eventType === 'EXECUTION_FAILED') failedCount += 1;
    else if (event.eventType === 'EXECUTION_OUTCOME_UNKNOWN') unknownCount += 1;
    else if (event.category === 'APPROVAL') approvalCount += 1;
    else if (event.eventType === 'PROPOSAL_CREATED') proposalCount += 1;
    else if (event.eventType === 'EXECUTION_VERIFIED') verifiedCount += 1;
  }

  return {
    totalEvents: allEvents.length,
    succeededCount,
    failedCount,
    unknownCount,
    approvalCount,
    proposalCount,
    verifiedCount,
  };
}

/**
 * Derives a read-only, reverse-chronological release audit timeline
 * from the repository session's proposals, approvals, and executions.
 * Never exposes approval tokens, token hashes, or API keys.
 */
export function buildAuditTimeline(session, options = {}) {
  const {
    eventType,
    status,
    featureName,
    operation,
    page = 1,
    limit = 20,
    nowMs = Date.now(),
  } = options;

  const allEvents = [
    ...buildProposalEvents(session),
    ...buildApprovalEvents(session, nowMs),
    ...buildExecutionEvents(session),
  ];

  allEvents.sort((a, b) => {
    const timeDiff = toTimestampMs(b.timestamp) - toTimestampMs(a.timestamp);
    if (timeDiff !== 0) return timeDiff;

    const prioDiff = (EVENT_PRIORITY[b.eventType] || 0) - (EVENT_PRIORITY[a.eventType] || 0);
    if (prioDiff !== 0) return prioDiff;

    return String(b.eventId).localeCompare(String(a.eventId));
  });

  const summary = computeSummary(allEvents);

  const normalizedEventType =
    typeof eventType === 'string' && eventType.trim() ? eventType.trim().toUpperCase() : null;
  const normalizedStatus =
    typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : null;
  const normalizedFeature =
    typeof featureName === 'string' && featureName.trim()
      ? featureName.trim().toLowerCase()
      : null;
  const normalizedOperation =
    typeof operation === 'string' && operation.trim() ? operation.trim().toUpperCase() : null;

  const filtered = allEvents.filter((event) => {
    if (normalizedEventType && String(event.eventType).toUpperCase() !== normalizedEventType) {
      return false;
    }
    if (normalizedStatus && String(event.status).toUpperCase() !== normalizedStatus) {
      return false;
    }
    if (
      normalizedFeature &&
      !String(event.featureName || '').toLowerCase().includes(normalizedFeature)
    ) {
      return false;
    }
    if (normalizedOperation && String(event.operation || '').toUpperCase() !== normalizedOperation) {
      return false;
    }
    return true;
  });

  const parsedPage = Number.isFinite(Number(page)) ? Math.max(1, Math.floor(Number(page))) : 1;
  const parsedLimit = Number.isFinite(Number(limit))
    ? Math.min(100, Math.max(1, Math.floor(Number(limit))))
    : 20;

  const total = filtered.length;
  const offset = (parsedPage - 1) * parsedLimit;
  const events = filtered.slice(offset, offset + parsedLimit);

  return {
    total,
    page: parsedPage,
    limit: parsedLimit,
    summary,
    events,
  };
}
