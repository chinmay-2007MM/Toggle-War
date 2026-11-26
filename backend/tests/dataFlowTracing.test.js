import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { createApp } from '../src/app.js';
import { cleanupIngestionSession } from '../src/services/sessionStore.js';

async function ingestAndAnalyzeZip(port, files) {
  const zip = new AdmZip();
  for (const [name, content] of files) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }

  const form = new FormData();
  form.append('file', new Blob([zip.toBuffer()], { type: 'application/zip' }), 'trace-fixture.zip');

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

test('Data-Flow Tracing: multi-hop Login.jsx -> authApi -> Express route -> controller -> service -> User.findOne', async () => {
  const app = createApp();
  const server = app.listen(0);
  let repoId;

  try {
    const { port } = server.address();
    repoId = await ingestAndAnalyzeZip(port, [
      [
        'frontend/src/Login.jsx',
        `
import { loginRequest } from './api/authApi';

export function Login() {
  function handleLogin() {
    return loginRequest('user@example.com', 'pass');
  }
  return <button onClick={handleLogin}>Sign in</button>;
}
`,
      ],
      [
        'frontend/src/api/authApi.js',
        `
import axios from 'axios';

export function loginRequest(email, password) {
  return axios.post('/api/auth/login', { email, password });
}
`,
      ],
      [
        'backend/src/app.js',
        `
import express from 'express';
import authRoutes from './routes/authRoutes';
const app = express();
app.use('/api/auth', authRoutes);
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
        'backend/src/controllers/authController.js',
        `
import { authenticateUser } from '../services/authService';
export async function loginController(req, res) {
  const user = await authenticateUser(req.body.email);
  return res.json(user);
}
`,
      ],
      [
        'backend/src/services/authService.js',
        `
import User from '../models/User';
export async function authenticateUser(email) {
  return User.findOne({ email });
}
`,
      ],
      [
        'backend/src/models/User.js',
        `
export default { name: 'UserModel' };
`,
      ],
    ]);

    const traceRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/trace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Trace the login flow from Login to database' }),
    });
    assert.equal(traceRes.status, 200);

    const traceBody = await traceRes.json();
    assert.equal(traceBody.success, true);
    assert.ok(traceBody.trace.disclaimer.includes('Static analysis'));
    assert.ok(traceBody.trace.paths.length >= 1);

    const primaryPath = traceBody.trace.paths[0];
    const filesInPath = primaryPath.steps.map((s) => s.filePath);

    assert.ok(filesInPath.includes('frontend/src/Login.jsx'));
    assert.ok(filesInPath.includes('frontend/src/api/authApi.js'));
    assert.ok(filesInPath.includes('backend/src/routes/authRoutes.js'));
    assert.ok(filesInPath.includes('backend/src/controllers/authController.js'));
    assert.ok(filesInPath.includes('backend/src/services/authService.js'));

    const dbStep = primaryPath.steps.find((s) => s.operationType === 'database_operation');
    assert.ok(dbStep);
    assert.equal(dbStep.symbolName, 'User.findOne');
    assert.equal(dbStep.relationType, 'DIRECT');
    assert.equal(dbStep.confidence, 'high');

    // Verify GET /traces and GET /traces/:traceId
    const listRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/traces`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.traces.length, 1);

    const singleRes = await fetch(
      `http://127.0.0.1:${port}/api/repos/${repoId}/traces/${traceBody.trace.traceId}`
    );
    assert.equal(singleRes.status, 200);
    const singleBody = await singleRes.json();
    assert.equal(singleBody.trace.traceId, traceBody.trace.traceId);
  } finally {
    if (repoId) await cleanupIngestionSession(repoId);
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Data-Flow Tracing: handles fetch(), dynamic/unresolved URLs, and circular calls safely', async () => {
  const app = createApp();
  const server = app.listen(0);
  let repoId;

  try {
    const { port } = server.address();
    repoId = await ingestAndAnalyzeZip(port, [
      [
        'src/cycleA.js',
        `
import { pingB } from './cycleB';
export function pingA() {
  return pingB();
}
`,
      ],
      [
        'src/cycleB.js',
        `
import { pingA } from './cycleA';
export function pingB() {
  return pingA();
}
`,
      ],
      [
        'src/fetcher.js',
        `
export function loadDynamic(endpoint) {
  return fetch(endpoint, { method: 'POST' });
}
`,
      ],
    ]);

    // Circular dependency protection
    const cycleRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/trace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'pingA' }),
    });
    assert.equal(cycleRes.status, 200);
    const cycleBody = await cycleRes.json();
    assert.ok(cycleBody.trace.paths.length >= 1);
    assert.ok(cycleBody.trace.paths[0].steps.length <= 4);

    // Dynamic URL marked UNRESOLVED with limitation reported
    const fetchRes = await fetch(`http://127.0.0.1:${port}/api/repos/${repoId}/trace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'loadDynamic' }),
    });
    assert.equal(fetchRes.status, 200);
    const fetchBody = await fetchRes.json();
    const apiStep = fetchBody.trace.paths[0]?.steps.find((s) => s.operationType === 'api_call');
    assert.ok(apiStep);
    assert.equal(apiStep.relationType, 'UNRESOLVED');
    assert.equal(apiStep.confidence, 'low');
    assert.ok(fetchBody.trace.limitations.length >= 1);

    // Invalid repository session & missing trace ID
    const badRepoRes = await fetch(`http://127.0.0.1:${port}/api/repos/invalid-id/trace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'login' }),
    });
    assert.equal(badRepoRes.status, 404);

    const badTraceRes = await fetch(
      `http://127.0.0.1:${port}/api/repos/${repoId}/traces/missing-trace`
    );
    assert.equal(badTraceRes.status, 404);
  } finally {
    if (repoId) await cleanupIngestionSession(repoId);
    await new Promise((resolve) => server.close(resolve));
  }
});
