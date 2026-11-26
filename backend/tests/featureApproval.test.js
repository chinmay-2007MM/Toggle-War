import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProposalSnapshotHash,
  createReleaseProposal,
} from '../src/services/featureProposalService.js';
import {
  consumeApproval,
  createApproval,
  getApprovalStatus,
  invalidateApproval,
  validateApproval,
} from '../src/services/featureApprovalService.js';
import {
  cleanupIngestionSession,
  createIngestionSession,
  saveImpactAnalysisToSession,
  saveReleaseProposalToSession,
} from '../src/services/sessionStore.js';

function createMockFetch({ features, environments, states }) {
  return async (url) => {
    if (url.endsWith('/api/v1/projects/56459/features/')) {
      return new Response(JSON.stringify(features), { status: 200 });
    }
    if (url.includes('/api/v1/environments/?project=56459')) {
      return new Response(JSON.stringify(environments), { status: 200 });
    }
    const envMatch = /\/api\/v1\/environments\/(\d+)\/$/.exec(url);
    if (envMatch) {
      const foundEnv = environments.find((e) => String(e.id) === envMatch[1]);
      return foundEnv
        ? new Response(JSON.stringify(foundEnv), { status: 200 })
        : new Response('Not found', { status: 404 });
    }
    const stateMatch = /\/api\/v1\/environments\/([^/]+)\/featurestates\/(?:\?feature=(\d+))?/.exec(
      url
    );
    if (stateMatch) {
      const env = environments.find((e) => e.api_key === stateMatch[1]);
      if (!env) return new Response('Not found', { status: 404 });
      const filtered = states.filter(
        (s) => s.environment === env.id && (!stateMatch[2] || String(s.feature) === stateMatch[2])
      );
      return new Response(JSON.stringify(filtered), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };
}

const ENVS = [
  { id: 120776, name: 'Development', project: 56459, api_key: 'dev_key_secret' },
  { id: 120777, name: 'Production', project: 56459, api_key: 'prod_key_secret' },
];

const FEATURES = [
  { id: 305104, name: 'show_demo_button', project: 56459, default_enabled: false },
];

async function setupSessionWithProposal(states = [{ id: 1, feature: 305104, environment: 120776, enabled: false }]) {
  const session = await createIngestionSession({ name: 'demo', source: 'zip' });
  saveImpactAnalysisToSession(session.id, {
    analysisId: 'imp-1',
    repositoryId: session.id,
    target: { relativePath: 'src/auth.js', label: 'auth.js' },
    directDependents: [],
    indirectDependents: [],
    affectedRoutes: [],
    relatedTraces: [],
    riskAssessment: { level: 'MEDIUM', score: 30, factors: [] },
    evidence: [],
  });

  const deps = {
    apiKey: 'fs_test_key',
    fetchImpl: createMockFetch({ features: FEATURES, environments: ENVS, states }),
  };

  const proposal = await createReleaseProposal(
    session,
    {
      impactAnalysisId: 'imp-1',
      operation: 'ENABLE_FEATURE',
      featureId: 305104,
      projectId: 56459,
      environmentId: 120776,
      reason: 'Enable demo button in Development',
    },
    deps
  );
  saveReleaseProposalToSession(session.id, proposal);
  return { session, proposal, deps };
}

test('Approval 4C: generates high-entropy token, stores hash only, and verifies bindings', async () => {
  const { session, proposal, deps } = await setupSessionWithProposal();

  try {
    const baseTime = 1_700_000_000_000;
    const { approval, approvalToken, notice } = await createApproval(session, proposal.proposalId, {
      ...deps,
      now: baseTime,
      ttlMs: 300_000,
    });

    assert.equal(approvalToken.length, 64); // 32 random bytes hex
    assert.ok(notice.includes('APPROVED'));
    assert.equal(approval.status, 'APPROVED');
    assert.equal(JSON.stringify(approval).includes(approvalToken), false);
    assert.equal('tokenHash' in approval, false);

    // Status endpoint never exposes raw token or tokenHash
    const statusView = getApprovalStatus(session, proposal.proposalId, baseTime + 10_000);
    assert.equal(statusView.status, 'APPROVED');
    assert.equal(statusView.remainingSeconds, 290);
    assert.equal(JSON.stringify(statusView).includes(approvalToken), false);

    // Correct binding succeeds
    const valid = validateApproval(session, proposal.proposalId, approvalToken, {
      proposalId: proposal.proposalId,
      operation: 'ENABLE_FEATURE',
      featureName: 'show_demo_button',
      featureId: 305104,
      projectId: 56459,
      environmentId: 120776,
      desiredState: true,
    }, { now: baseTime + 10_000 });
    assert.equal(valid.valid, true);

    // Wrong bindings rejected
    for (const badContext of [
      { proposalId: 'other-proposal' },
      { operation: 'DISABLE_FEATURE' },
      { featureName: 'other_flag' },
      { projectId: 99999 },
      { environmentId: 120777 },
      { desiredState: false },
    ]) {
      assert.throws(
        () => validateApproval(session, proposal.proposalId, approvalToken, badContext, { now: baseTime + 10_000 }),
        { code: 'TOKEN_BINDING_MISMATCH', statusCode: 403 }
      );
    }

    // Wrong raw token rejected
    assert.throws(
      () => validateApproval(session, proposal.proposalId, 'a'.repeat(64), {}, { now: baseTime + 10_000 }),
      { code: 'INVALID_APPROVAL_TOKEN', statusCode: 403 }
    );

    // Double approval rejected
    await assert.rejects(
      () => createApproval(session, proposal.proposalId, deps),
      { code: 'INVALID_APPROVAL_STATE_TRANSITION', statusCode: 409 }
    );
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Approval 4C: enforces expiry, single-use consumption, replay protection, and invalidation on modification', async () => {
  const { session, proposal, deps } = await setupSessionWithProposal();

  try {
    const baseTime = 1_700_000_000_000;
    const { approvalToken } = await createApproval(session, proposal.proposalId, {
      ...deps,
      now: baseTime,
      ttlMs: 60_000,
    });

    // Boundary expiry (now === expiresAt) rejected
    assert.throws(
      () => validateApproval(session, proposal.proposalId, approvalToken, {}, { now: baseTime + 60_000 }),
      { code: 'APPROVAL_EXPIRED', statusCode: 410 }
    );
    assert.equal(getApprovalStatus(session, proposal.proposalId, baseTime + 60_000).status, 'EXPIRED');
  } finally {
    await cleanupIngestionSession(session.id);
  }

  // Single-use consumption & replay rejection
  const s2 = await setupSessionWithProposal();
  try {
    const baseTime = 1_700_000_000_000;
    const { approvalToken } = await createApproval(s2.session, s2.proposal.proposalId, {
      ...s2.deps,
      now: baseTime,
    });

    const consumed = consumeApproval(s2.session, s2.proposal.proposalId, approvalToken, {}, { now: baseTime + 1000 });
    assert.equal(consumed.consumed, true);
    assert.equal(consumed.approval.status, 'CONSUMED');

    // Replay rejected
    assert.throws(
      () => consumeApproval(s2.session, s2.proposal.proposalId, approvalToken, {}, { now: baseTime + 2000 }),
      { code: 'APPROVAL_ALREADY_CONSUMED', statusCode: 409 }
    );
  } finally {
    await cleanupIngestionSession(s2.session.id);
  }

  // Modified proposal invalidates approval
  const s3 = await setupSessionWithProposal();
  try {
    const { approvalToken } = await createApproval(s3.session, s3.proposal.proposalId, s3.deps);
    const originalHash = s3.proposal.snapshotHash;
    assert.equal(computeProposalSnapshotHash(s3.proposal), originalHash);

    // Tamper with proposal after approval
    s3.proposal.desiredState = false;
    assert.throws(
      () => validateApproval(s3.session, s3.proposal.proposalId, approvalToken),
      { code: 'APPROVAL_INVALIDATED', statusCode: 409 }
    );
  } finally {
    await cleanupIngestionSession(s3.session.id);
  }
});

test('Approval 4C: stale-state protection, manual invalidation, and cross-session isolation', async () => {
  const { session, proposal } = await setupSessionWithProposal();
  const otherSession = await createIngestionSession({ name: 'other', source: 'zip' });

  try {
    // Live Flagsmith state flipped to enabled before approval -> reject stale state!
    const staleDeps = {
      apiKey: 'fs_test_key',
      fetchImpl: createMockFetch({
        features: FEATURES,
        environments: ENVS,
        states: [{ id: 1, feature: 305104, environment: 120776, enabled: true }],
      }),
    };

    await assert.rejects(
      () => createApproval(session, proposal.proposalId, staleDeps),
      { code: 'STALE_STATE_DETECTED', statusCode: 409 }
    );
    assert.equal(proposal.status, 'REJECTED');

    // Cross-session access rejected
    assert.throws(
      () => getApprovalStatus(otherSession, proposal.proposalId),
      { code: 'PROPOSAL_NOT_FOUND', statusCode: 404 }
    );

    // Manual invalidation flow
    const fresh = await setupSessionWithProposal();
    try {
      const { approvalToken } = await createApproval(fresh.session, fresh.proposal.proposalId, fresh.deps);
      const inv = invalidateApproval(fresh.session, fresh.proposal.proposalId, 'Changed mind');
      assert.equal(inv.status, 'INVALIDATED');
      assert.throws(
        () => validateApproval(fresh.session, fresh.proposal.proposalId, approvalToken),
        { code: 'APPROVAL_INVALIDATED', statusCode: 409 }
      );
    } finally {
      await cleanupIngestionSession(fresh.session.id);
    }
  } finally {
    await cleanupIngestionSession(session.id);
    await cleanupIngestionSession(otherSession.id);
  }
});
