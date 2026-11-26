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
    assert.equal(data.integrations.llm.configured, false);
    assert.equal(data.integrations.flagsmith.sdkConfigured, false);
    assert.equal(data.integrations.flagsmith.managementConfigured, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
