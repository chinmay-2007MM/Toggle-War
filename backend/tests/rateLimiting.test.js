import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { parsePositiveIntEnv } from '../src/config/env.js';
import { createApiRateLimiters } from '../src/middleware/rateLimit.js';

async function withServer(app, fn) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Rate Limit config validation rejects non-positive, non-integer, and invalid values', () => {
  assert.equal(parsePositiveIntEnv('TEST_VAR', undefined, 10), 10);
  assert.equal(parsePositiveIntEnv('TEST_VAR', '', 10), 10);
  assert.equal(parsePositiveIntEnv('TEST_VAR', '25', 10), 25);

  assert.throws(() => parsePositiveIntEnv('TEST_VAR', '0', 10), /positive integer/);
  assert.throws(() => parsePositiveIntEnv('TEST_VAR', '-5', 10), /positive integer/);
  assert.throws(() => parsePositiveIntEnv('TEST_VAR', '12.5', 10), /positive integer/);
  assert.throws(() => parsePositiveIntEnv('TEST_VAR', 'abc', 10), /positive integer/);

  assert.throws(
    () => createApiRateLimiters({ general: { windowMs: 0, max: 10 } }),
    /Invalid windowMs/
  );
  assert.throws(
    () => createApiRateLimiters({ ingestion: { windowMs: 1000, max: -1 } }),
    /Invalid max/
  );
});

test('Rate Limit: requests below limit succeed, exceeding returns 429 with safe JSON and draft-7 headers', async () => {
  const rateLimiters = createApiRateLimiters({
    general: { windowMs: 60_000, max: 2 },
    ingestion: { windowMs: 60_000, max: 1 },
    aiAndAnalysis: { windowMs: 60_000, max: 1 },
    releaseMutations: { windowMs: 60_000, max: 1 },
  });

  await withServer(createApp({ rateLimiters }), async (baseUrl) => {
    const r1 = await fetch(`${baseUrl}/api/repos/nonexistent/graph`);
    assert.equal(r1.status, 404); // Normal session-not-found response preserved
    assert.ok(r1.headers.get('ratelimit') || r1.headers.get('ratelimit-limit'));

    const r2 = await fetch(`${baseUrl}/api/repos/nonexistent/graph`);
    assert.equal(r2.status, 404);

    const r3 = await fetch(`${baseUrl}/api/repos/nonexistent/graph`);
    assert.equal(r3.status, 429);
    const body = await r3.json();
    assert.equal(body.success, false);
    assert.equal(body.code, 'RATE_LIMIT_EXCEEDED');
    assert.equal(typeof body.error, 'string');
    assert.equal(JSON.stringify(body).includes('GEMINI_API_KEY'), false);
    assert.equal(JSON.stringify(body).includes('stack'), false);
  });
});

test('Rate Limit: ingestion, AI/analysis, release mutation, and general limiters have independent counters', async () => {
  const rateLimiters = createApiRateLimiters({
    general: { windowMs: 60_000, max: 2 },
    ingestion: { windowMs: 60_000, max: 1 },
    aiAndAnalysis: { windowMs: 60_000, max: 1 },
    releaseMutations: { windowMs: 60_000, max: 1 },
  });

  await withServer(createApp({ rateLimiters }), async (baseUrl) => {
    // 1. Exhaust ingestion limiter
    const ing1 = await fetch(`${baseUrl}/api/repos/ingest/github`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryUrl: 'not-a-url' }),
    });
    assert.equal(ing1.status, 400);

    const ing2 = await fetch(`${baseUrl}/api/repos/ingest/github`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryUrl: 'not-a-url' }),
    });
    assert.equal(ing2.status, 429);
    assert.equal((await ing2.json()).code, 'INGESTION_RATE_LIMIT_EXCEEDED');

    // 2. AI/analysis limiter is still completely independent
    const ai1 = await fetch(`${baseUrl}/api/repos/missing-id/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'hi' }),
    });
    assert.equal(ai1.status, 404);

    const ai2 = await fetch(`${baseUrl}/api/repos/missing-id/analyze`, {
      method: 'POST',
    });
    assert.equal(ai2.status, 429);
    assert.equal((await ai2.json()).code, 'AI_ANALYSIS_RATE_LIMIT_EXCEEDED');

    // 3. Release mutation limiter is still completely independent
    const rel1 = await fetch(`${baseUrl}/api/repos/missing-id/release-proposals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(rel1.status, 404);

    const rel2 = await fetch(`${baseUrl}/api/repos/missing-id/release-proposals/p1/approve`, {
      method: 'POST',
    });
    assert.equal(rel2.status, 429);
    assert.equal((await rel2.json()).code, 'RELEASE_RATE_LIMIT_EXCEEDED');

    // 4. General limiter is still completely independent
    const gen1 = await fetch(`${baseUrl}/api/repos/missing-id/traces`);
    assert.equal(gen1.status, 404);

    // 5. Health check remains accessible even when all API limiters are exhausted
    for (let i = 0; i < 5; i += 1) {
      const h = await fetch(`${baseUrl}/api/health`);
      assert.equal(h.status, 200);
    }
  });
});

test('Rate Limit: ZIP ingestion route is protected by the ingestion limiter', async () => {
  const rateLimiters = createApiRateLimiters({
    general: { windowMs: 60_000, max: 5 },
    ingestion: { windowMs: 60_000, max: 1 },
    aiAndAnalysis: { windowMs: 60_000, max: 5 },
    releaseMutations: { windowMs: 60_000, max: 5 },
  });

  await withServer(createApp({ rateLimiters }), async (baseUrl) => {
    const z1 = await fetch(`${baseUrl}/api/repos/ingest/zip`, { method: 'POST' });
    assert.equal(z1.status, 400);

    const z2 = await fetch(`${baseUrl}/api/repos/ingest/zip`, { method: 'POST' });
    assert.equal(z2.status, 429);
    assert.equal((await z2.json()).code, 'INGESTION_RATE_LIMIT_EXCEEDED');
  });
});
