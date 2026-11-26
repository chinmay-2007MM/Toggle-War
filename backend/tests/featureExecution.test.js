import test from 'node:test';
import assert from 'node:assert/strict';
import { createReleaseProposal } from '../src/services/featureProposalService.js';
import { createApproval, getApprovalStatus } from '../src/services/featureApprovalService.js';
import { executeApprovedProposal } from '../src/services/featureReleaseExecutionService.js';
import {
  cleanupIngestionSession,
  createIngestionSession,
  saveImpactAnalysisToSession,
  saveReleaseProposalToSession,
} from '../src/services/sessionStore.js';

function createStatefulMockFetch({
  initialFeatures = [{ id: 305104, name: 'show_demo_button', project: 56459, default_enabled: false }],
  initialStates = [{ id: 1, feature: 305104, environment: 120776, enabled: false }],
  onWriteHook = null,
} = {}) {
  const environments = [
    { id: 120776, name: 'Development', project: 56459, api_key: 'dev_env_key_secret' },
    { id: 120777, name: 'Production', project: 56459, api_key: 'prod_env_key_secret' },
  ];
  const features = initialFeatures.map((f) => ({ ...f }));
  const states = initialStates.map((s) => ({ ...s }));
  let nextFeatureId = 400000;
  let nextStateId = 500;

  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';

    if (onWriteHook && (method === 'POST' || method === 'PATCH')) {
      const hookResult = await onWriteHook({ url, method, body: init.body, features, states });
      if (hookResult) return hookResult;
    }

    if (method === 'GET' && url.endsWith('/api/v1/projects/')) {
      return new Response(JSON.stringify([{ id: 56459, name: 'RepoMind AI' }]), { status: 200 });
    }

    if (method === 'GET' && url.endsWith('/api/v1/projects/56459/features/')) {
      return new Response(JSON.stringify(features), { status: 200 });
    }

    const singleFeatMatch = /\/api\/v1\/projects\/56459\/features\/(\d+)\/$/.exec(url);
    if (method === 'GET' && singleFeatMatch) {
      const f = features.find((x) => String(x.id) === singleFeatMatch[1]);
      return f ? new Response(JSON.stringify(f), { status: 200 }) : new Response('Not found', { status: 404 });
    }

    if (method === 'POST' && url.endsWith('/api/v1/projects/56459/features/')) {
      const payload = JSON.parse(init.body);
      const created = {
        id: ++nextFeatureId,
        name: payload.name,
        description: payload.description || '',
        project: 56459,
        default_enabled: Boolean(payload.default_enabled),
      };
      features.push(created);
      states.push({
        id: ++nextStateId,
        feature: created.id,
        environment: 120776,
        enabled: Boolean(payload.default_enabled),
      });
      return new Response(JSON.stringify(created), { status: 201 });
    }

    if (method === 'GET' && url.includes('/api/v1/environments/?project=56459')) {
      return new Response(JSON.stringify(environments), { status: 200 });
    }

    const stateGetMatch = /\/api\/v1\/environments\/([^/]+)\/featurestates\/(?:\?feature=(\d+))?$/.exec(url);
    if (method === 'GET' && stateGetMatch) {
      const env = environments.find((e) => e.api_key === stateGetMatch[1]);
      if (!env) return new Response('Not found', { status: 404 });
      const filtered = states.filter(
        (s) => s.environment === env.id && (!stateGetMatch[2] || String(s.feature) === stateGetMatch[2])
      );
      return new Response(JSON.stringify(filtered), { status: 200 });
    }

    const statePatchMatch = /\/api\/v1\/environments\/([^/]+)\/featurestates\/(\d+)\/$/.exec(url);
    if (method === 'PATCH' && statePatchMatch) {
      const env = environments.find((e) => e.api_key === statePatchMatch[1]);
      const st = states.find((s) => s.environment === env?.id && String(s.id) === statePatchMatch[2]);
      if (!st) return new Response('Not found', { status: 404 });
      const payload = JSON.parse(init.body);
      st.enabled = Boolean(payload.enabled);
      return new Response(JSON.stringify(st), { status: 200 });
    }

    return new Response('Upstream error', { status: 500 });
  };

  return { fetchImpl, features, states };
}

async function createSessionWithAnalysis() {
  const session = await createIngestionSession({ name: 'demo', source: 'zip' });
  saveImpactAnalysisToSession(session.id, {
    analysisId: 'imp-4d',
    repositoryId: session.id,
    target: { relativePath: 'src/auth.js', label: 'auth.js' },
    directDependents: [],
    indirectDependents: [],
    affectedRoutes: [],
    relatedTraces: [],
    riskAssessment: { level: 'MEDIUM', score: 30, factors: [] },
    evidence: [],
  });
  return session;
}

test('Execution 4D: CREATE_FEATURE_DISABLED, ENABLE_FEATURE, and DISABLE_FEATURE succeed with read-after-write verification', async () => {
  const session = await createSessionWithAnalysis();
  const { fetchImpl } = createStatefulMockFetch();
  const deps = { apiKey: 'fs_secret_key', fetchImpl };

  try {
    // 1. CREATE_FEATURE_DISABLED
    const createProp = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'CREATE_FEATURE_DISABLED',
        featureName: 'google_auth_enabled',
        projectId: 56459,
        environmentId: 120776,
        reason: 'Gate Google Auth',
      },
      deps
    );
    saveReleaseProposalToSession(session.id, createProp);
    const createAppRes = await createApproval(session, createProp.proposalId, deps);
    const createExec = await executeApprovedProposal(
      session,
      createProp.proposalId,
      createAppRes.approvalToken,
      deps
    );
    assert.equal(createExec.status, 'SUCCESS');
    assert.equal(createExec.verifiedActualState, false);
    assert.ok(createExec.featureId > 0);
    assert.equal(JSON.stringify(createExec).includes('fs_secret_key'), false);
    assert.equal(JSON.stringify(createExec).includes(createAppRes.approvalToken), false);

    // 2. ENABLE_FEATURE on show_demo_button
    const enableProp = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'ENABLE_FEATURE',
        featureId: 305104,
        projectId: 56459,
        environmentId: 120776,
        reason: 'Enable demo button in Dev',
      },
      deps
    );
    saveReleaseProposalToSession(session.id, enableProp);
    const enableApproval = await createApproval(session, enableProp.proposalId, deps);
    const enableExec = await executeApprovedProposal(
      session,
      enableProp.proposalId,
      enableApproval.approvalToken,
      deps
    );
    assert.equal(enableExec.status, 'SUCCESS');
    assert.equal(enableExec.expectedPreviousState, false);
    assert.equal(enableExec.requestedState, true);
    assert.equal(enableExec.verifiedActualState, true);

    // 3. Replay attempt with same token rejected
    await assert.rejects(
      () =>
        executeApprovedProposal(
          session,
          enableProp.proposalId,
          enableApproval.approvalToken,
          deps
        ),
      { code: 'REJECTED_INVALID_APPROVAL', statusCode: 409 }
    );

    // 4. DISABLE_FEATURE on show_demo_button
    const disableProp = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'DISABLE_FEATURE',
        featureId: 305104,
        projectId: 56459,
        environmentId: 120776,
        reason: 'Disable demo button in Dev',
      },
      deps
    );
    saveReleaseProposalToSession(session.id, disableProp);
    const disableApproval = await createApproval(session, disableProp.proposalId, deps);
    const disableExec = await executeApprovedProposal(
      session,
      disableProp.proposalId,
      disableApproval.approvalToken,
      deps
    );
    assert.equal(disableExec.status, 'SUCCESS');
    assert.equal(disableExec.expectedPreviousState, true);
    assert.equal(disableExec.requestedState, false);
    assert.equal(disableExec.verifiedActualState, false);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Execution 4D: handles stale state, verification mismatch, timeout outcome unknown, and Production rejection', async () => {
  const session = await createSessionWithAnalysis();

  try {
    // 1. Stale state before execution
    const { fetchImpl, states } = createStatefulMockFetch();
    const deps = { apiKey: 'fs_secret_key', fetchImpl };

    const prop1 = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'ENABLE_FEATURE',
        featureId: 305104,
        projectId: 56459,
        environmentId: 120776,
        reason: 'Enable test',
      },
      deps
    );
    saveReleaseProposalToSession(session.id, prop1);
    const app1 = await createApproval(session, prop1.proposalId, deps);

    // Flip remote state out-of-band before execute!
    states[0].enabled = true;
    await assert.rejects(
      () => executeApprovedProposal(session, prop1.proposalId, app1.approvalToken, deps),
      { code: 'REJECTED_STALE_STATE', statusCode: 409 }
    );

    // 2. Verification mismatch (PATCH returns 200 but state remains false)
    states[0].enabled = false;
    const mismatchMock = createStatefulMockFetch({
      onWriteHook: ({ method }) => {
        if (method === 'PATCH') {
          return new Response(JSON.stringify({ id: 1, enabled: true }), { status: 200 });
        }
        return null;
      },
    });
    const mismatchDeps = { apiKey: 'fs_secret_key', fetchImpl: mismatchMock.fetchImpl };
    const prop2 = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'ENABLE_FEATURE',
        featureId: 305104,
        projectId: 56459,
        environmentId: 120776,
        reason: 'Mismatch test',
      },
      mismatchDeps
    );
    saveReleaseProposalToSession(session.id, prop2);
    const app2 = await createApproval(session, prop2.proposalId, mismatchDeps);
    const exec2 = await executeApprovedProposal(session, prop2.proposalId, app2.approvalToken, mismatchDeps);
    assert.equal(exec2.status, 'VERIFICATION_FAILED');
    assert.equal(exec2.verifiedActualState, false);

    // 3. Timeout consumes token and records EXECUTION_OUTCOME_UNKNOWN without retrying
    const timeoutMock = createStatefulMockFetch({
      onWriteHook: ({ method }) => {
        if (method === 'POST') {
          const err = new Error('Timed out');
          err.name = 'TimeoutError';
          throw err;
        }
        return null;
      },
    });
    const timeoutDeps = { apiKey: 'fs_secret_key', fetchImpl: timeoutMock.fetchImpl };
    const prop3 = await createReleaseProposal(
      session,
      {
        impactAnalysisId: 'imp-4d',
        operation: 'CREATE_FEATURE_DISABLED',
        featureName: 'timeout_flag',
        projectId: 56459,
        environmentId: 120776,
        reason: 'Timeout test',
      },
      timeoutDeps
    );
    saveReleaseProposalToSession(session.id, prop3);
    const app3 = await createApproval(session, prop3.proposalId, timeoutDeps);
    const exec3 = await executeApprovedProposal(session, prop3.proposalId, app3.approvalToken, timeoutDeps);
    assert.equal(exec3.status, 'EXECUTION_OUTCOME_UNKNOWN');
    assert.equal(getApprovalStatus(session, prop3.proposalId).status, 'CONSUMED');

    // 4. Production environment rejection even if proposal tampered
    prop3.environmentId = 120777;
    prop3.environmentName = 'Production';
    await assert.rejects(
      () => executeApprovedProposal(session, prop3.proposalId, app3.approvalToken, deps),
      { code: 'REJECTED_PRODUCTION_ENVIRONMENT', statusCode: 403 }
    );
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
