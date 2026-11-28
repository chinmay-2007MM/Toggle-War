import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAuditTimeline } from '../src/services/releaseAuditService.js';
import { handleGetReleaseAudit } from '../src/controllers/featureReleaseController.js';
import {
  cleanupIngestionSession,
  createIngestionSession,
  saveReleaseExecutionToSession,
  saveReleaseProposalToSession,
} from '../src/services/sessionStore.js';

function createSampleProposal(repositoryId, overrides = {}) {
  return {
    proposalId: 'prop-1',
    repositoryId,
    impactAnalysisId: 'impact-1',
    operation: 'ENABLE_FEATURE',
    featureName: 'show_demo_button',
    featureId: 305104,
    projectId: 56459,
    environmentId: 120776,
    environmentName: 'Development',
    expectedCurrentState: false,
    desiredState: true,
    reason: 'Enable demo button after impact review',
    affectedFiles: ['frontend/src/App.jsx'],
    affectedRoutes: ['/api/demo'],
    relatedTraces: ['trace-1'],
    riskLevel: 'LOW',
    riskScore: 18,
    createdAt: '2026-11-28T10:00:00.000Z',
    status: 'PENDING_APPROVAL',
    snapshotHash: 'secret_snapshot_hash_should_never_leak',
    ...overrides,
  };
}

function createSampleApproval(repositoryId, overrides = {}) {
  return {
    approvalId: 'app-1',
    proposalId: 'prop-1',
    repositoryId,
    tokenHash: 'secret_token_hash_should_never_leak',
    snapshotHash: 'secret_snapshot_hash_should_never_leak',
    operation: 'ENABLE_FEATURE',
    featureName: 'show_demo_button',
    featureId: 305104,
    projectId: 56459,
    environmentId: 120776,
    desiredState: true,
    expectedCurrentState: false,
    status: 'APPROVED',
    approvedAt: '2026-11-28T10:01:00.000Z',
    expiresAt: '2026-11-28T10:06:00.000Z',
    consumedAt: null,
    invalidatedAt: null,
    invalidationReason: null,
    ...overrides,
  };
}

function createSampleExecution(repositoryId, overrides = {}) {
  return {
    executionId: 'exec-1',
    proposalId: 'prop-1',
    repositoryId,
    impactAnalysisId: 'impact-1',
    featureId: 305104,
    featureName: 'show_demo_button',
    projectId: 56459,
    environmentId: 120776,
    operation: 'ENABLE_FEATURE',
    expectedPreviousState: false,
    requestedState: true,
    verifiedActualState: true,
    approvalTimestamp: '2026-11-28T10:01:00.000Z',
    executionStartedAt: '2026-11-28T10:02:00.000Z',
    executionFinishedAt: '2026-11-28T10:02:02.000Z',
    verificationTimestamp: '2026-11-28T10:02:03.000Z',
    status: 'SUCCESS',
    safeErrorMessage: null,
    verificationNotice: null,
    ...overrides,
  };
}

test('Release Audit: empty history returns 0 events and zeroed summary', async () => {
  const session = await createIngestionSession({ name: 'empty-repo', source: 'zip' });
  try {
    const result = buildAuditTimeline(session);
    assert.equal(result.total, 0);
    assert.deepEqual(result.events, []);
    assert.equal(result.summary.totalEvents, 0);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: generates PROPOSAL_CREATED event from proposal without approval', async () => {
  const session = await createIngestionSession({ name: 'prop-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    const result = buildAuditTimeline(session);
    assert.equal(result.total, 1);
    assert.equal(result.events[0].eventType, 'PROPOSAL_CREATED');
    assert.equal(result.events[0].featureName, 'show_demo_button');
    assert.equal(result.summary.proposalCount, 1);
    assert.equal(result.summary.approvalCount, 0);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: emits approval events only when approval records exist (granted, expired, invalidated)', async () => {
  const session = await createIngestionSession({ name: 'app-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    session.releaseApprovals.set(
      'prop-1',
      createSampleApproval(session.id, {
        status: 'EXPIRED',
        approvedAt: '2026-11-28T10:01:00.000Z',
        expiresAt: '2026-11-28T10:06:00.000Z',
      })
    );
    saveReleaseProposalToSession(
      session.id,
      createSampleProposal(session.id, {
        proposalId: 'prop-2',
        createdAt: '2026-11-28T10:10:00.000Z',
      })
    );
    session.releaseApprovals.set(
      'prop-2',
      createSampleApproval(session.id, {
        approvalId: 'app-2',
        proposalId: 'prop-2',
        status: 'INVALIDATED',
        approvedAt: '2026-11-28T10:11:00.000Z',
        invalidatedAt: '2026-11-28T10:12:00.000Z',
        invalidationReason: 'Cancelled by reviewer',
      })
    );

    const result = buildAuditTimeline(session);
    const types = result.events.map((e) => e.eventType);
    assert.ok(types.includes('APPROVAL_GRANTED'));
    assert.ok(types.includes('APPROVAL_EXPIRED'));
    assert.ok(types.includes('APPROVAL_INVALIDATED'));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: successful execution emits EXECUTION_SUCCEEDED and EXECUTION_VERIFIED with verifiedActualState', async () => {
  const session = await createIngestionSession({ name: 'exec-ok', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    session.releaseApprovals.set(
      'prop-1',
      createSampleApproval(session.id, { status: 'CONSUMED', consumedAt: '2026-11-28T10:02:00.000Z' })
    );
    saveReleaseExecutionToSession(session.id, createSampleExecution(session.id));

    const result = buildAuditTimeline(session);
    const verifiedEvent = result.events.find((e) => e.eventType === 'EXECUTION_VERIFIED');
    const succeededEvent = result.events.find((e) => e.eventType === 'EXECUTION_SUCCEEDED');

    assert.ok(verifiedEvent);
    assert.ok(succeededEvent);
    assert.equal(verifiedEvent.details.verifiedActualState, true);
    assert.equal(succeededEvent.status, 'SUCCESS');
    assert.equal(result.summary.succeededCount, 1);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: failed execution emits EXECUTION_FAILED with safeErrorMessage', async () => {
  const session = await createIngestionSession({ name: 'exec-fail', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    saveReleaseExecutionToSession(
      session.id,
      createSampleExecution(session.id, {
        executionId: 'exec-fail-1',
        status: 'FAILED',
        verifiedActualState: null,
        verificationTimestamp: null,
        safeErrorMessage: 'Flagsmith API returned 502 Bad Gateway',
      })
    );

    const result = buildAuditTimeline(session);
    const failedEvent = result.events.find((e) => e.eventType === 'EXECUTION_FAILED');
    assert.ok(failedEvent);
    assert.equal(failedEvent.status, 'FAILED');
    assert.equal(failedEvent.details.safeErrorMessage, 'Flagsmith API returned 502 Bad Gateway');
    assert.equal(result.summary.failedCount, 1);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: unknown outcome emits EXECUTION_OUTCOME_UNKNOWN with verificationNotice', async () => {
  const session = await createIngestionSession({ name: 'exec-unk', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    saveReleaseExecutionToSession(
      session.id,
      createSampleExecution(session.id, {
        executionId: 'exec-unk-1',
        status: 'OUTCOME_UNKNOWN',
        verifiedActualState: null,
        verificationNotice: 'Post-write read timed out',
      })
    );

    const result = buildAuditTimeline(session);
    const unkEvent = result.events.find((e) => e.eventType === 'EXECUTION_OUTCOME_UNKNOWN');
    assert.ok(unkEvent);
    assert.equal(unkEvent.status, 'OUTCOME_UNKNOWN');
    assert.equal(unkEvent.details.verificationNotice, 'Post-write read timed out');
    assert.equal(result.summary.unknownCount, 1);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: events are sorted in reverse chronological order', async () => {
  const session = await createIngestionSession({ name: 'order-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    session.releaseApprovals.set(
      'prop-1',
      createSampleApproval(session.id, {
        status: 'CONSUMED',
        consumedAt: '2026-11-28T10:02:00.000Z',
      })
    );
    saveReleaseExecutionToSession(session.id, createSampleExecution(session.id));

    const result = buildAuditTimeline(session);
    for (let i = 1; i < result.events.length; i += 1) {
      assert.ok(
        Date.parse(result.events[i - 1].timestamp) >= Date.parse(result.events[i].timestamp)
      );
    }
    assert.equal(result.events[0].eventType, 'EXECUTION_VERIFIED');
    assert.equal(result.events[result.events.length - 1].eventType, 'PROPOSAL_CREATED');
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: isolates events strictly per repository session', async () => {
  const sessionA = await createIngestionSession({ name: 'repo-a', source: 'zip' });
  const sessionB = await createIngestionSession({ name: 'repo-b', source: 'zip' });
  try {
    saveReleaseProposalToSession(
      sessionA.id,
      createSampleProposal(sessionA.id, { proposalId: 'prop-a', featureName: 'feature_alpha' })
    );
    saveReleaseProposalToSession(
      sessionB.id,
      createSampleProposal(sessionB.id, { proposalId: 'prop-b', featureName: 'feature_beta' })
    );

    const auditA = buildAuditTimeline(sessionA);
    assert.equal(auditA.total, 1);
    assert.equal(auditA.events[0].featureName, 'feature_alpha');
  } finally {
    await cleanupIngestionSession(sessionA.id);
    await cleanupIngestionSession(sessionB.id);
  }
});

test('Release Audit: supports eventType, status, featureName, operation filters and pagination', async () => {
  const session = await createIngestionSession({ name: 'filter-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(
      session.id,
      createSampleProposal(session.id, {
        proposalId: 'p1',
        featureName: 'show_demo_button',
        operation: 'ENABLE_FEATURE',
        createdAt: '2026-11-28T10:00:00.000Z',
      })
    );
    saveReleaseProposalToSession(
      session.id,
      createSampleProposal(session.id, {
        proposalId: 'p2',
        featureName: 'dark_mode_v2',
        operation: 'DISABLE_FEATURE',
        createdAt: '2026-11-28T10:05:00.000Z',
      })
    );
    saveReleaseExecutionToSession(
      session.id,
      createSampleExecution(session.id, {
        executionId: 'e1',
        proposalId: 'p1',
        featureName: 'show_demo_button',
        operation: 'ENABLE_FEATURE',
        status: 'SUCCESS',
      })
    );

    const byFeature = buildAuditTimeline(session, { featureName: 'dark_mode' });
    assert.equal(byFeature.total, 1);
    assert.equal(byFeature.events[0].featureName, 'dark_mode_v2');

    const byOperation = buildAuditTimeline(session, { operation: 'DISABLE_FEATURE' });
    assert.equal(byOperation.total, 1);

    const byStatus = buildAuditTimeline(session, { status: 'SUCCESS' });
    assert.equal(byStatus.total, 1);
    assert.equal(byStatus.events[0].eventType, 'EXECUTION_SUCCEEDED');

    const page1 = buildAuditTimeline(session, { page: 1, limit: 2 });
    const page2 = buildAuditTimeline(session, { page: 2, limit: 2 });
    assert.equal(page1.events.length, 2);
    assert.equal(page2.events.length, 2);
    assert.notEqual(page1.events[0].eventId, page2.events[0].eventId);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: never exposes tokenHash, snapshotHash, raw tokens, or API keys', async () => {
  const session = await createIngestionSession({ name: 'sec-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));
    session.releaseApprovals.set('prop-1', createSampleApproval(session.id));
    saveReleaseExecutionToSession(session.id, createSampleExecution(session.id));

    const serialized = JSON.stringify(buildAuditTimeline(session));
    assert.equal(serialized.includes('secret_token_hash_should_never_leak'), false);
    assert.equal(serialized.includes('secret_snapshot_hash_should_never_leak'), false);
    assert.equal(serialized.includes('tokenHash'), false);
    assert.equal(serialized.includes('snapshotHash'), false);
    assert.equal(serialized.includes('managementApiKey'), false);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Release Audit: controller returns 200 for valid session and 404 for missing session', async () => {
  const session = await createIngestionSession({ name: 'ctrl-repo', source: 'zip' });
  try {
    saveReleaseProposalToSession(session.id, createSampleProposal(session.id));

    let capturedStatus = null;
    let capturedBody = null;
    const res = {
      status(code) {
        capturedStatus = code;
        return this;
      },
      json(payload) {
        capturedBody = payload;
        return this;
      },
    };

    handleGetReleaseAudit(
      { params: { repositoryId: session.id }, query: { page: '1', limit: '10' } },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(capturedStatus, 200);
    assert.equal(capturedBody.success, true);
    assert.equal(capturedBody.total, 1);

    let missingStatus = null;
    let missingBody = null;
    handleGetReleaseAudit(
      { params: { repositoryId: 'non-existent-id' }, query: {} },
      {
        status(code) {
          missingStatus = code;
          return this;
        },
        json(payload) {
          missingBody = payload;
          return this;
        },
      },
      (err) => {
        throw err;
      }
    );

    assert.equal(missingStatus, 404);
    assert.equal(missingBody.code, 'SESSION_NOT_FOUND');
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
