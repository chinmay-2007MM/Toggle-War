import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { cleanupIngestionSession } from '../src/services/sessionStore.js';

async function ingestAndAnalyze(port, files) {
  const zip = new AdmZip();
  for (const [name, content] of files) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }
  const form = new FormData();
  form.append('file', new Blob([zip.toBuffer()], { type: 'application/zip' }), 'tm-repo.zip');

  const ingestRes = await fetch(`http://127.0.0.1:${port}/api/repos/ingest/zip`, {
    method: 'POST',
    body: form,
  });
  const ingestBody = await ingestRes.json();
  const repoId = ingestBody.repository.id;

  const analyzeRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/analyze`, {
    method: 'POST',
  });
  assert.equal(analyzeRes.status, 200);
  return repoId;
}

test('Time Machine: file & symbol impact, multi-hop traversal, routes, traces, risk, and AI fallback', async () => {
  const app = createApp();
  const server = app.listen(0);
  let repoId;

  try {
    const { port } = server.address();
    repoId = await ingestAndAnalyze(port, [
      [
        'backend/src/services/authService.js',
        `
import User from '../models/User';
import missingHelper from './missingHelper';
export async function authenticateUser(email) {
  return User.findOne({ email });
}
`,
      ],
      [
        'backend/src/models/User.js',
        `export default { name: 'User' };`,
      ],
      [
        'backend/src/controllers/authController.js',
        `
import { authenticateUser } from '../services/authService';
export async function loginController(req, res) {
  return res.json(await authenticateUser(req.body.email));
}
`,
      ],
      [
        'backend/src/routes/authRoutes.js',
        `
import express from 'express';
import { loginController } from '../controllers/authController';
const router = express.Router();
router.post('/login', loginController);
export default router;
`,
      ],
      [
        'backend/src/server.js',
        `
import express from 'express';
import authRoutes from './routes/authRoutes';
const app = express();
app.use('/api/auth', authRoutes);
`,
      ],
    ]);

    // 1. File-level impact analysis
    const res = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/impact-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: { type: 'file', value: 'backend/src/services/authService.js' },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.disambiguationRequired, false);

    const impact = body.impactAnalysis;
    assert.equal(impact.target.relativePath, 'backend/src/services/authService.js');

    // Direct dependent: authController.js
    assert.ok(
      impact.directDependents.some(
        (d) => d.relativePath === 'backend/src/controllers/authController.js'
      )
    );

    // Transitive dependents: authRoutes.js, POST /login route, server.js
    const indirectPaths = impact.indirectDependents.map((d) => d.relativePath || d.label);
    assert.ok(indirectPaths.includes('backend/src/routes/authRoutes.js'));
    assert.ok(indirectPaths.includes('backend/src/server.js'));
    assert.ok(impact.affectedRoutes.some((r) => r.label === 'POST /api/auth/login'));

    // Unresolved dependency reported
    assert.ok(
      impact.unresolvedDependencies.some((u) => u.specifier === './missingHelper')
    );

    // Related data-flow trace identified
    assert.ok(impact.relatedTraces.length >= 1);

    // Risk assessment populated with explainable factors
    assert.ok(['MEDIUM', 'HIGH', 'CRITICAL'].includes(impact.riskAssessment.level));
    assert.ok(impact.riskAssessment.score > 0);
    assert.ok(impact.riskAssessment.factors.length >= 3);

    // Deterministic file-by-file plan
    assert.equal(impact.implementationPlan.requiredChanges.length, 1);
    assert.ok(impact.implementationPlan.recommendedChanges.length >= 1);

    // 2. Symbol-level impact analysis
    const symRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/impact-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: { type: 'symbol', value: 'authenticateUser' },
      }),
    });
    assert.equal(symRes.status, 200);
    const symBody = await symRes.json();
    assert.equal(symBody.impactAnalysis.target.label, 'authenticateUser');

    // 3. List & get by ID
    const listRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/impact-analyses`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.impactAnalyses.length, 2);

    const getRes = await fetch(
      `http://127.0.0.1:${port}/api/repos/${repoId}/impact-analyses/${impact.analysisId}`
    );
    assert.equal(getRes.status, 200);

    // 4. AI planning endpoint gracefully reports unconfigured AI + deterministic plan
    // Temporarily disable Gemini config so no live external API call is made during tests.
    const origGeminiKey = env.gemini.apiKey;
    const origGeminiConfigured = env.gemini.isConfigured;
    env.gemini.apiKey = '';
    env.gemini.isConfigured = false;
    let planRes;
    try {
      planRes = await fetch(
        `http://127.0.0.1:${port}/api/repos/${repoId}/impact-analyses/${impact.analysisId}/plan`,
        { method: 'POST' }
      );
    } finally {
      env.gemini.apiKey = origGeminiKey;
      env.gemini.isConfigured = origGeminiConfigured;
    }
    assert.equal(planRes.status, 200);
    const planBody = await planRes.json();
    assert.equal(planBody.plan.aiAvailable, false);
    assert.equal(planBody.plan.provider, 'gemini');
    assert.ok(planBody.plan.message.includes('not configured'));
    assert.ok(planBody.plan.implementationPlan.requiredChanges.length === 1);
  } finally {
    if (repoId) await cleanupIngestionSession(repoId);
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Time Machine: disambiguates duplicate symbols, handles cycles, and rejects invalid sessions', async () => {
  const app = createApp();
  const server = app.listen(0);
  let repoId;

  try {
    const { port } = server.address();
    repoId = await ingestAndAnalyze(port, [
      [
        'src/a.js',
        `
import { runB } from './b';
export function helper() { return 1; }
export function runA() { return runB(); }
`,
      ],
      [
        'src/b.js',
        `
import { runA } from './a';
export function helper() { return 2; }
export function runB() { return runA(); }
`,
      ],
    ]);

    // Multiple symbols with identical name -> disambiguationRequired
    const ambRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/impact-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: { type: 'symbol', value: 'helper' } }),
    });
    assert.equal(ambRes.status, 200);
    const ambBody = await ambRes.json();
    assert.equal(ambBody.disambiguationRequired, true);
    assert.equal(ambBody.candidates.length, 2);

    // Circular dependency does not infinite-loop or duplicate nodes
    const cycleRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/impact-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: { type: 'file', value: 'src/a.js' } }),
    });
    assert.equal(cycleRes.status, 200);
    const cycleBody = await cycleRes.json();
    const ids = [
      ...cycleBody.impactAnalysis.directDependents.map((d) => d.id),
      ...cycleBody.impactAnalysis.indirectDependents.map((d) => d.id),
    ];
    assert.equal(new Set(ids).size, ids.length);

    // Invalid session ID
    const badRes = await fetch(`http://127.0.0.1:${port}/api/repos/no-such-session/impact-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: { type: 'file', value: 'src/a.js' } }),
    });
    assert.equal(badRes.status, 404);
  } finally {
    if (repoId) await cleanupIngestionSession(repoId);
    await new Promise((resolve) => server.close(resolve));
  }
});
