import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFeatureStateInEnvironment,
  getFlagsmithFeature,
  listFlagsmithFeatures,
} from '../src/services/flagsmithService.js';
import { createReleaseProposal } from '../src/services/featureProposalService.js';
import {
  cleanupIngestionSession,
  createIngestionSession,
  saveImpactAnalysisToSession,
} from '../src/services/sessionStore.js';

function createMockFlagsmithFetch({ features = [], environments = [], states = [] } = {}) {
  return async (url) => {
    if (url.endsWith('/api/v1/projects/56459/features/')) {
      return new Response(JSON.stringify(features), { status: 200 });
    }
    const featMatch = /\/api\/v1\/projects\/56459\/features\/(\d+)\/$/.exec(url);
    if (featMatch) {
      const found = features.find((f) => String(f.id) === featMatch[1]);
      return found
        ? new Response(JSON.stringify(found), { status: 200 })
        : new Response('Not found', { status: 404 });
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
    return new Response('Upstream error', { status: 500 });
  };
}

const SAMPLE_ENVS = [
  { id: 120776, name: 'Development', project: 56459, api_key: 'dev_env_key_secret' },
  { id: 120777, name: 'Production', project: 56459, api_key: 'prod_env_key_secret' },
];

const SAMPLE_FEATURES = [
  { id: 1, name: 'google_auth_enabled', description: 'Google OAuth', project: 56459, default_enabled: false },
  { id: 2, name: 'dark_mode_v2', description: 'Dark UI', project: 56459, default_enabled: true },
  { id: 3, name: 'auth_rate_limit', description: 'Rate limit', project: 56459, default_enabled: false },
  { id: 4, name: 'auth_audit_log', description: 'Audit log', project: 56459, default_enabled: false },
];

const SAMPLE_STATES = [
  { id: 10, feature: 1, environment: 120776, enabled: false },
  { id: 11, feature: 2, environment: 120776, enabled: true },
  { id: 12, feature: 1, environment: 120777, enabled: false },
];

test('Flagsmith 4B: lists features, retrieves individual feature, and retrieves environment state', async () => {
  const fetchImpl = createMockFlagsmithFetch({
    features: SAMPLE_FEATURES,
    environments: SAMPLE_ENVS,
    states: SAMPLE_STATES,
  });
  const deps = { apiKey: 'fs_key', fetchImpl };

  const features = await listFlagsmithFeatures(56459, deps);
  assert.equal(features.length, 4);
  assert.equal(features[0].name, 'google_auth_enabled');

  const single = await getFlagsmithFeature(56459, 1, deps);
  assert.equal(single.id, 1);

  const state = await getFeatureStateInEnvironment(1, 120776, deps);
  assert.equal(state.enabled, false);
  assert.equal(state.environmentName, 'Development');
  assert.equal(JSON.stringify(state).includes('dev_env_key_secret'), false);

  await assert.rejects(() => getFlagsmithFeature(56459, 'bad', deps), { code: 'INVALID_FEATURE_ID' });
  await assert.rejects(() => getFeatureStateInEnvironment(1, 'bad', deps), { code: 'INVALID_ENVIRONMENT_ID' });
  await assert.rejects(() => listFlagsmithFeatures(56459, { apiKey: '' }), { code: 'FLAGSMITH_NOT_CONFIGURED' });
});

test('Proposals 4B: validates create/enable/disable, duplicates, ambiguity, redundant states, and blocks Production', async () => {
  const session = await createIngestionSession({ name: 'sample', source: 'zip' });
  const analysisId = 'analysis-123';
  saveImpactAnalysisToSession(session.id, {
    analysisId,
    repositoryId: session.id,
    target: { relativePath: 'src/services/authService.js', label: 'authService.js' },
    directDependents: [{ relativePath: 'src/controllers/authController.js' }],
    indirectDependents: [],
    affectedRoutes: [{ label: 'POST /api/login', relativePath: 'src/routes/auth.js', startLine: 5 }],
    relatedTraces: [{ traceId: 't-1', entryPoint: 'Login.jsx', exitPoint: 'User.findOne' }],
    riskAssessment: { level: 'HIGH', score: 62, factors: [{ name: 'Auth', points: 15, evidence: 'Auth file' }] },
    evidence: [{ source: 'authController.js', target: 'authService.js', relationship: 'IMPORTS', line: 2 }],
  });

  const deps = {
    apiKey: 'fs_key',
    fetchImpl: createMockFlagsmithFetch({
      features: SAMPLE_FEATURES,
      environments: SAMPLE_ENVS,
      states: SAMPLE_STATES,
    }),
  };

  try {
    // 1. Valid CREATE_FEATURE_DISABLED
    const createProp = await createReleaseProposal(
      session,
      {
        impactAnalysisId: analysisId,
        operation: 'CREATE_FEATURE_DISABLED',
        featureName: 'new_oauth_flow',
        projectId: 56459,
        environmentId: 120776,
        reason: 'Gradual rollout for OAuth',
      },
      deps
    );
    assert.equal(createProp.status, 'AWAITING_APPROVAL');
    assert.equal(createProp.desiredState, false);
    assert.equal(createProp.riskLevel, 'HIGH');
    assert.ok(createProp.affectedFiles.includes('src/services/authService.js'));

    // 2. Valid ENABLE_FEATURE (currently disabled)
    const enableProp = await createReleaseProposal(
      session,
      {
        impactAnalysisId: analysisId,
        operation: 'ENABLE_FEATURE',
        featureId: 1,
        projectId: 56459,
        environmentId: 120776,
        reason: 'Enable Google auth in Dev',
      },
      deps
    );
    assert.equal(enableProp.expectedCurrentState, false);
    assert.equal(enableProp.desiredState, true);

    // 3. Duplicate feature creation rejected
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: analysisId,
            operation: 'CREATE_FEATURE_DISABLED',
            featureName: 'google_auth_enabled',
            projectId: 56459,
            environmentId: 120776,
            reason: 'Dup test',
          },
          deps
        ),
      { code: 'DUPLICATE_FEATURE', statusCode: 409 }
    );

    // 4. Ambiguous feature name rejected
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: analysisId,
            operation: 'ENABLE_FEATURE',
            featureName: 'auth_',
            projectId: 56459,
            environmentId: 120776,
            reason: 'Ambiguous test',
          },
          deps
        ),
      { code: 'AMBIGUOUS_FEATURE', statusCode: 409 }
    );

    // 5. Already-enabled feature rejected for ENABLE_FEATURE
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: analysisId,
            operation: 'ENABLE_FEATURE',
            featureId: 2,
            projectId: 56459,
            environmentId: 120776,
            reason: 'Already enabled',
          },
          deps
        ),
      { code: 'REDUNDANT_ENABLE_PROPOSAL', statusCode: 409 }
    );

    // 6. Already-disabled feature rejected for DISABLE_FEATURE
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: analysisId,
            operation: 'DISABLE_FEATURE',
            featureId: 1,
            projectId: 56459,
            environmentId: 120776,
            reason: 'Already disabled',
          },
          deps
        ),
      { code: 'REDUNDANT_DISABLE_PROPOSAL', statusCode: 409 }
    );

    // 7. Production proposal rejected
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: analysisId,
            operation: 'ENABLE_FEATURE',
            featureId: 1,
            projectId: 56459,
            environmentId: 120777,
            reason: 'Prod attempt',
          },
          deps
        ),
      { code: 'PRODUCTION_PROPOSAL_FORBIDDEN', statusCode: 403 }
    );

    // 8. Missing impact analysis rejected
    await assert.rejects(
      () =>
        createReleaseProposal(
          session,
          {
            impactAnalysisId: 'missing-analysis',
            operation: 'CREATE_FEATURE_DISABLED',
            featureName: 'safe_flag',
            projectId: 56459,
            environmentId: 120776,
            reason: 'Missing analysis',
          },
          deps
        ),
      { code: 'IMPACT_ANALYSIS_NOT_FOUND', statusCode: 404 }
    );
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
