import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { env, parsePortEnv, parsePositiveIntEnv } from '../src/config/env.js';
import { getFlagsmithConfigSummary } from '../src/services/flagsmithService.js';
import { createGracefulShutdown } from '../src/utils/gracefulShutdown.js';

test('Config Hardening: parsePortEnv and parsePositiveIntEnv reject invalid numeric settings', () => {
  assert.equal(parsePortEnv('PORT', undefined, 5000), 5000);
  assert.equal(parsePortEnv('PORT', '8080', 5000), 8080);

  assert.throws(() => parsePortEnv('PORT', '0', 5000), /positive integer/);
  assert.throws(() => parsePortEnv('PORT', '70000', 5000), /between 1 and 65535/);
  assert.throws(() => parsePortEnv('PORT', 'abc', 5000), /positive integer/);
  assert.throws(() => parsePositiveIntEnv('SESSION_TTL_MS', '-100', 60000), /positive integer/);
  assert.throws(() => parsePositiveIntEnv('SHUTDOWN_TIMEOUT_MS', '0', 10000), /positive integer/);
});

test('Config Hardening: Flagsmith identifiers are exposed from centralized env config', () => {
  assert.ok(Number.isSafeInteger(env.flagsmith.allowedProjectId) && env.flagsmith.allowedProjectId > 0);
  assert.ok(Number.isSafeInteger(env.flagsmith.devEnvironmentId) && env.flagsmith.devEnvironmentId > 0);
  assert.ok(
    Number.isSafeInteger(env.flagsmith.productionEnvironmentId) &&
      env.flagsmith.productionEnvironmentId > 0
  );
  assert.ok(Number.isSafeInteger(env.shutdownTimeoutMs) && env.shutdownTimeoutMs > 0);
});

test('Flagsmith config summary distinguishes NOT_CONFIGURED vs CONFIGURED_UNVERIFIED without leaking keys', () => {
  const unconfigured = getFlagsmithConfigSummary({
    isManagementConfigured: false,
    isSdkConfigured: false,
    apiUrl: 'https://api.flagsmith.com',
    projectId: '',
    environmentName: '',
    organisationApiKey: 'secret-should-never-appear',
  });
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.status, 'NOT_CONFIGURED');
  assert.equal(unconfigured.verified, false);
  assert.equal(JSON.stringify(unconfigured).includes('secret-should-never-appear'), false);

  const configured = getFlagsmithConfigSummary({
    isManagementConfigured: true,
    isSdkConfigured: false,
    apiUrl: 'https://api.flagsmith.com',
    projectId: '56459',
    environmentName: 'Development',
    organisationApiKey: 'secret-should-never-appear',
  });
  assert.equal(configured.configured, true);
  assert.equal(configured.status, 'CONFIGURED_UNVERIFIED');
  assert.equal(configured.verified, false);
  assert.equal(JSON.stringify(configured).includes('secret-should-never-appear'), false);
});

test('Graceful Shutdown: stops cleanup service, ignores duplicate signals, and closes cleanly', async () => {
  let stopCalls = 0;
  let closeCalls = 0;
  const exitCodes = [];

  const fakeServer = {
    close(cb) {
      closeCalls += 1;
      setImmediate(() => cb());
    },
  };

  const shutdown = createGracefulShutdown({
    server: fakeServer,
    stopCleanup: () => {
      stopCalls += 1;
    },
    timeoutMs: 2000,
    onExit: (code) => exitCodes.push(code),
    logger: { warn: () => {} },
  });

  const [first, second] = await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
  assert.equal(first.ignored, false);
  assert.equal(first.timedOut, false);
  assert.equal(first.exitCode, 0);
  assert.equal(second.ignored, true);
  assert.equal(stopCalls, 1);
  assert.equal(closeCalls, 1);
  assert.deepEqual(exitCodes, [0]);
});

test('Graceful Shutdown: allows in-flight HTTP request to finish before closing', async () => {
  let stopCalled = false;
  let releaseResponse;
  const responseGate = new Promise((r) => { releaseResponse = r; });
  let requestStartedResolve;
  const requestStarted = new Promise((r) => { requestStartedResolve = r; });

  const server = http.createServer(async (_req, res) => {
    requestStartedResolve();
    await responseGate;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const exitCodes = [];

  const shutdown = createGracefulShutdown({
    server,
    stopCleanup: () => {
      stopCalled = true;
    },
    timeoutMs: 5000,
    onExit: (code) => exitCodes.push(code),
    logger: { warn: () => {} },
  });

  const reqPromise = fetch(`http://127.0.0.1:${port}/`);
  await requestStarted;

  const shutdownPromise = shutdown('SIGTERM');
  releaseResponse();

  const res = await reqPromise;
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  const result = await shutdownPromise;
  assert.equal(stopCalled, true);
  assert.equal(result.timedOut, false);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(exitCodes, [0]);
});

test('Graceful Shutdown: forces exit code 1 when grace period expires', async () => {
  const exitCodes = [];
  const shutdown = createGracefulShutdown({
    server: {
      close() {
        // Intentionally never invoke callback to simulate hung connection
      },
    },
    stopCleanup: () => {},
    timeoutMs: 30,
    onExit: (code) => exitCodes.push(code),
    logger: { warn: () => {} },
  });

  const result = await shutdown('SIGTERM');
  assert.equal(result.timedOut, true);
  assert.equal(result.exitCode, 1);
  assert.deepEqual(exitCodes, [1]);
});
