import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

async function fetchHealth(app) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    const data = await response.json();
    return { status: response.status, data };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /api/health returns 200 and reports real Gemini status when configured', async () => {
  const origApiKey = env.gemini.apiKey;
  const origConfigured = env.gemini.isConfigured;
  const origModel = env.gemini.model;

  env.gemini.apiKey = 'AIzaTestHealthKeyNeverExposed';
  env.gemini.isConfigured = true;
  env.gemini.model = 'gemini-3.5-flash-lite';

  try {
    const { status, data } = await fetchHealth(createApp());
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
    assert.equal(data.service, 'repomind-backend');

    // New explicit Gemini status (never falsely claims live verified)
    assert.equal(data.integrations.gemini.configured, true);
    assert.equal(data.integrations.gemini.provider, 'gemini');
    assert.equal(data.integrations.gemini.model, 'gemini-3.5-flash-lite');
    assert.equal(data.integrations.gemini.status, 'CONFIGURED_UNVERIFIED');
    assert.equal(data.integrations.gemini.verified, false);

    // Backward-compatible llm field reflects real Gemini config
    assert.equal(data.integrations.llm.configured, true);
    assert.equal(data.integrations.llm.provider, 'gemini');
    assert.equal(data.integrations.llm.status, 'CONFIGURED_UNVERIFIED');
    assert.equal(data.integrations.llm.verified, false);

    // Existing Flagsmith fields preserved with honest unverified status
    assert.equal(typeof data.integrations.flagsmith.sdkConfigured, 'boolean');
    assert.equal(typeof data.integrations.flagsmith.managementConfigured, 'boolean');
    assert.equal(typeof data.integrations.flagsmith.configured, 'boolean');
    assert.equal(data.integrations.flagsmith.verified, false);
    assert.ok(
      ['NOT_CONFIGURED', 'CONFIGURED_UNVERIFIED'].includes(data.integrations.flagsmith.status)
    );

    // Never expose API key
    const serialized = JSON.stringify(data);
    assert.equal(serialized.includes('AIzaTestHealthKeyNeverExposed'), false);
    assert.equal(serialized.includes('apiKey'), false);
  } finally {
    env.gemini.apiKey = origApiKey;
    env.gemini.isConfigured = origConfigured;
    env.gemini.model = origModel;
  }
});

test('GET /api/health reports NOT_CONFIGURED when Gemini API key is missing', async () => {
  const origApiKey = env.gemini.apiKey;
  const origConfigured = env.gemini.isConfigured;

  env.gemini.apiKey = '';
  env.gemini.isConfigured = false;

  try {
    const { status, data } = await fetchHealth(createApp());
    assert.equal(status, 200);
    assert.equal(data.integrations.gemini.configured, false);
    assert.equal(data.integrations.gemini.provider, 'gemini');
    assert.equal(data.integrations.gemini.status, 'NOT_CONFIGURED');
    assert.equal(data.integrations.gemini.verified, false);
    assert.equal(data.integrations.llm.configured, false);
    assert.equal(data.integrations.llm.status, 'NOT_CONFIGURED');
  } finally {
    env.gemini.apiKey = origApiKey;
    env.gemini.isConfigured = origConfigured;
  }
});
