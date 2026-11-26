import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkFlagsmithStatus,
  listFlagsmithEnvironments,
  listFlagsmithProjects,
} from '../src/services/flagsmithService.js';

test('Flagsmith Connectivity: reports NOT_CONFIGURED when API key is missing', async () => {
  const status = await checkFlagsmithStatus({ apiKey: '' });
  assert.equal(status.status, 'NOT_CONFIGURED');
  assert.equal(status.configured, false);
  assert.equal(status.connected, false);
});

test('Flagsmith Connectivity: verifies CONNECTED state and never leaks API key', async () => {
  const secretKey = 'fs_org_secret_test_key_12345';
  let capturedAuthHeader = null;

  const status = await checkFlagsmithStatus({
    apiKey: secretKey,
    apiUrl: 'https://api.flagsmith.com',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.flagsmith.com/api/v1/projects/');
      assert.equal(init.method, 'GET');
      capturedAuthHeader = init.headers.Authorization;
      return new Response(
        JSON.stringify([{ id: 101, name: 'RepoMind Demo', uuid: 'uuid-101', organisation: 1 }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(capturedAuthHeader, `Api-Key ${secretKey}`);
  assert.equal(status.status, 'CONNECTED');
  assert.equal(status.configured, true);
  assert.equal(status.connected, true);
  assert.equal(status.projectCount, 1);
  assert.equal(JSON.stringify(status).includes(secretKey), false);
});

test('Flagsmith Connectivity: handles 401/403 invalid credentials without leaking key', async () => {
  const secretKey = 'fs_invalid_key_999';
  const status = await checkFlagsmithStatus({
    apiKey: secretKey,
    fetchImpl: async () => new Response('{"detail":"Invalid token"}', { status: 401 }),
  });

  assert.equal(status.status, 'API_ERROR');
  assert.equal(status.connected, false);
  assert.equal(status.errorCode, 'FLAGSMITH_AUTH_ERROR');
  assert.equal(JSON.stringify(status).includes(secretKey), false);
});

test('Flagsmith Connectivity: handles request timeout and malformed JSON', async () => {
  const timeoutStatus = await checkFlagsmithStatus({
    apiKey: 'fs_key',
    fetchImpl: async () => {
      const err = new Error('The operation timed out');
      err.name = 'TimeoutError';
      throw err;
    },
  });
  assert.equal(timeoutStatus.status, 'API_ERROR');
  assert.equal(timeoutStatus.errorCode, 'FLAGSMITH_TIMEOUT');

  const malformedStatus = await checkFlagsmithStatus({
    apiKey: 'fs_key',
    fetchImpl: async () => new Response('not-json', { status: 200 }),
  });
  assert.equal(malformedStatus.status, 'API_ERROR');
  assert.equal(malformedStatus.errorCode, 'FLAGSMITH_MALFORMED_RESPONSE');
});

test('Flagsmith Discovery: lists projects and environments with safe metadata only', async () => {
  const projects = await listFlagsmithProjects({
    apiKey: 'fs_key',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          results: [{ id: 55, name: 'Payments', uuid: 'p-55', organisation: 9 }],
        }),
        { status: 200 }
      ),
  });
  assert.equal(projects.length, 1);
  assert.equal(projects[0].id, 55);
  assert.equal(projects[0].name, 'Payments');

  const envs = await listFlagsmithEnvironments(55, {
    apiKey: 'fs_key',
    fetchImpl: async (url) => {
      assert.equal(url, 'https://api.flagsmith.com/api/v1/environments/?project=55');
      return new Response(
        JSON.stringify([
          { id: 1, name: 'Development', api_key: 'env_secret_should_not_leak', project: 55 },
        ]),
        { status: 200 }
      );
    },
  });
  assert.equal(envs.length, 1);
  assert.equal(envs[0].name, 'Development');
  assert.equal(JSON.stringify(envs).includes('env_secret_should_not_leak'), false);

  await assert.rejects(
    () => listFlagsmithEnvironments('', { apiKey: 'fs_key' }),
    { code: 'INVALID_PROJECT_ID', statusCode: 400 }
  );
});
