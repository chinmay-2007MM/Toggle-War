import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

test('GET /api/health returns 200 and integration status', async () => {
  const app = createApp();
  const server = app.listen(0);

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(response.status, 200);

    const data = await response.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.service, 'repomind-backend');
    assert.equal(typeof data.integrations.llm.configured, 'boolean');
    assert.equal(typeof data.integrations.flagsmith.sdkConfigured, 'boolean');
    assert.equal(typeof data.integrations.flagsmith.managementConfigured, 'boolean');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
