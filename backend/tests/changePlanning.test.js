import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChangePlan } from '../src/services/changePlanningService.js';
import { getGeminiConfigStatus } from '../src/services/geminiService.js';

function createSampleImpact() {
  return {
    analysisId: 'impact-sample-1',
    target: {
      id: 'file:src/services/authService.js',
      type: 'file',
      label: 'authService.js',
      relativePath: 'src/services/authService.js',
    },
    directDependents: [
      {
        id: 'file:src/controllers/authController.js',
        type: 'file',
        label: 'authController.js',
        relativePath: 'src/controllers/authController.js',
      },
    ],
    indirectDependents: [
      {
        id: 'file:src/routes/authRoutes.js',
        type: 'file',
        label: 'authRoutes.js',
        relativePath: 'src/routes/authRoutes.js',
      },
    ],
    affectedRoutes: [{ method: 'POST', path: '/api/auth/login' }],
    riskAssessment: {
      level: 'HIGH',
      score: 68,
      factors: [
        { name: 'Auth logic', evidence: 'Target path matches auth pattern.' },
      ],
    },
    implementationPlan: {
      requiredChanges: [
        {
          filePath: 'src/services/authService.js',
          priority: 'required',
          suggestedChange: 'Update auth validation carefully.',
          reason: 'Direct modification target.',
        },
      ],
      recommendedChanges: [
        {
          filePath: 'src/controllers/authController.js',
          priority: 'recommended',
          suggestedChange: 'Verify loginHandler contract.',
          reason: 'Direct dependent.',
        },
      ],
      optionalImprovements: [],
    },
    testingRecommendations: [
      {
        type: 'api',
        description: 'Verify POST /api/auth/login returns 200/401 properly.',
        protects: 'Authentication endpoint contract.',
      },
    ],
  };
}

test('Gemini config status distinguishes configured-unverified vs not-configured without leaking keys', () => {
  const configured = getGeminiConfigStatus({
    apiKey: 'AIzaSecretNeverLeak',
    model: 'gemini-3.5-flash-lite',
    isConfigured: true,
  });
  assert.equal(configured.configured, true);
  assert.equal(configured.status, 'CONFIGURED_UNVERIFIED');
  assert.equal(configured.verified, false);
  assert.equal(JSON.stringify(configured).includes('AIzaSecretNeverLeak'), false);

  const missing = getGeminiConfigStatus({
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    isConfigured: false,
  });
  assert.equal(missing.configured, false);
  assert.equal(missing.status, 'NOT_CONFIGURED');
  assert.equal(missing.verified, false);
});

test('Change Planning: returns deterministic plan when Gemini is not configured', async () => {
  const impact = createSampleImpact();
  const plan = await generateChangePlan(impact, {
    geminiDeps: { apiKey: '', model: 'gemini-3.5-flash-lite' },
  });

  assert.equal(plan.aiAvailable, false);
  assert.equal(plan.configured, false);
  assert.equal(plan.fallbackUsed, false);
  assert.equal(plan.provider, 'gemini');
  assert.ok(plan.message.includes('GEMINI_API_KEY'));
  assert.equal(plan.implementationPlan.requiredChanges.length, 1);
});

test('Change Planning: uses existing Gemini service and wraps repository context as untrusted data', async () => {
  const impact = createSampleImpact();
  let capturedPrompt = '';

  const plan = await generateChangePlan(impact, {
    geminiDeps: {
      apiKey: 'AIzaMockKey123',
      model: 'gemini-3.5-flash-lite',
      generateContent: async ({ contents }) => {
        capturedPrompt = contents;
        return {
          text: JSON.stringify({
            explanation: 'Refined auth change plan grounded in impact analysis.',
            implementationPlan: {
              requiredChanges: [
                {
                  filePath: 'src/services/authService.js',
                  priority: 'required',
                  suggestedChange: 'Preserve verifyCredentials return signature.',
                  reason: 'Direct target used by authController.',
                },
              ],
              recommendedChanges: [
                {
                  filePath: 'src/controllers/authController.js',
                  priority: 'recommended',
                  suggestedChange: 'Confirm 401 handling remains intact.',
                  reason: 'Direct caller of authService.',
                },
              ],
              optionalImprovements: [],
            },
            testingRecommendations: [
              {
                type: 'unit',
                description: 'Test verifyCredentials with valid and missing credentials.',
                protects: 'Auth validation logic.',
              },
            ],
            regressionScenarios: [
              {
                area: 'Login API',
                observation: 'POST /api/auth/login may fail if return shape changes.',
              },
            ],
          }),
        };
      },
    },
  });

  assert.equal(capturedPrompt.includes('<UNTRUSTED_REPOSITORY_DATA>'), true);
  assert.equal(plan.aiAvailable, true);
  assert.equal(plan.configured, true);
  assert.equal(plan.fallbackUsed, false);
  assert.equal(plan.provider, 'gemini');
  assert.equal(plan.model, 'gemini-3.5-flash-lite');
  assert.equal(plan.explanation, 'Refined auth change plan grounded in impact analysis.');
  assert.equal(plan.implementationPlan.requiredChanges[0].filePath, 'src/services/authService.js');
});

test('Change Planning: strips unsupported/fabricated file references from Gemini output', async () => {
  const impact = createSampleImpact();
  const plan = await generateChangePlan(impact, {
    geminiDeps: {
      apiKey: 'AIzaMockKey123',
      model: 'gemini-3.5-flash-lite',
      generateContent: async () => ({
        text: JSON.stringify({
          explanation: 'Plan with one real file and one hallucinated file.',
          implementationPlan: {
            requiredChanges: [
              {
                filePath: 'src/services/authService.js',
                priority: 'required',
                suggestedChange: 'Update authService safely.',
                reason: 'Target file.',
              },
              {
                filePath: 'src/fabricated/doesNotExist.js',
                priority: 'required',
                suggestedChange: 'Delete this nonexistent file.',
                reason: 'Hallucinated.',
              },
            ],
            recommendedChanges: [],
            optionalImprovements: [],
          },
          testingRecommendations: [],
          regressionScenarios: [],
        }),
      }),
    },
  });

  assert.equal(plan.aiAvailable, true);
  assert.equal(plan.implementationPlan.requiredChanges.length, 1);
  assert.equal(plan.implementationPlan.requiredChanges[0].filePath, 'src/services/authService.js');
  assert.equal(JSON.stringify(plan).includes('doesNotExist.js'), false);
  assert.ok(plan.message.includes('1 unverified file reference'));
});

test('Change Planning: falls back deterministically on malformed Gemini JSON', async () => {
  const impact = createSampleImpact();
  const plan = await generateChangePlan(impact, {
    geminiDeps: {
      apiKey: 'AIzaMockKey123',
      model: 'gemini-3.5-flash-lite',
      generateContent: async () => ({ text: 'not valid json at all' }),
    },
  });

  assert.equal(plan.aiAvailable, false);
  assert.equal(plan.configured, true);
  assert.equal(plan.fallbackUsed, true);
  assert.ok(plan.message.includes('malformed'));
  assert.equal(plan.implementationPlan.requiredChanges.length, 1);
});

test('Change Planning: falls back deterministically on provider failure without leaking secrets', async () => {
  const impact = createSampleImpact();
  const secretKey = 'AIzaSuperSecretFailureKey999';

  const plan = await generateChangePlan(impact, {
    geminiDeps: {
      apiKey: secretKey,
      model: 'gemini-3.5-flash-lite',
      generateContent: async () => {
        const err = new Error(`Upstream failure with key ${secretKey}`);
        err.status = 503;
        throw err;
      },
    },
  });

  assert.equal(plan.aiAvailable, false);
  assert.equal(plan.configured, true);
  assert.equal(plan.fallbackUsed, true);
  assert.equal(plan.implementationPlan.requiredChanges.length, 1);
  assert.equal(JSON.stringify(plan).includes(secretKey), false);
});
