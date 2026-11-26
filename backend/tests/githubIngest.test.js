import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ingestGithubRepository } from '../src/services/githubService.js';
import { cleanupIngestionSession } from '../src/services/sessionStore.js';
import { validateGitHubUrl } from '../src/utils/pathSecurity.js';

test('GitHub: accepts valid public GitHub URL and discovers files', async () => {
  const validated = validateGitHubUrl('https://github.com/expressjs/express');
  assert.equal(validated.owner, 'expressjs');
  assert.equal(validated.repoName, 'express');
  assert.equal(validated.cloneUrl, 'https://github.com/expressjs/express.git');

  const validatedWithGit = validateGitHubUrl('https://github.com/expressjs/express.git');
  assert.equal(validatedWithGit.repoName, 'express');

  const result = await ingestGithubRepository('https://github.com/acme/sample-app', {
    fetchImpl: async () => new Response(null, { status: 200 }),
    cloneImpl: async (_url, targetDir) => {
      await fs.mkdir(path.join(targetDir, 'src'), { recursive: true });
      await fs.writeFile(path.join(targetDir, 'src', 'index.js'), 'export const ok = true;\n');
      await fs.writeFile(path.join(targetDir, 'package.json'), '{"name":"sample-app"}\n');
    },
  });

  try {
    assert.equal(result.name, 'sample-app');
    assert.equal(result.source, 'github');
    assert.equal(result.status, 'completed');
    assert.equal(result.totalFiles, 2);
    assert.equal(result.supportedFiles, 2);
    assert.equal(result.languages.javascript, 1);
    assert.equal(result.languages.json, 1);
  } finally {
    await cleanupIngestionSession(result.id);
  }
});

test('GitHub: rejects attacker-controlled hostnames and IP addresses', () => {
  for (const badUrl of [
    'https://evil.com/owner/repo',
    'https://github.com.evil.com/owner/repo',
    'https://127.0.0.1/owner/repo',
    'https://[::1]/owner/repo',
  ]) {
    assert.throws(() => validateGitHubUrl(badUrl), { code: 'UNTRUSTED_HOST' });
  }
});

test('GitHub: rejects URL containing username/password credentials', () => {
  assert.throws(
    () => validateGitHubUrl('https://token:secret@github.com/owner/repo'),
    { code: 'URL_CREDENTIALS_FORBIDDEN' }
  );
});

test('GitHub: rejects URL using an unexpected port', () => {
  assert.throws(
    () => validateGitHubUrl('https://github.com:8443/owner/repo'),
    { code: 'URL_PORT_FORBIDDEN' }
  );
});

test('GitHub: rejects malformed URLs and non-HTTPS protocols', () => {
  assert.throws(() => validateGitHubUrl('not-a-valid-url'), { code: 'INVALID_GITHUB_URL' });
  assert.throws(
    () => validateGitHubUrl('http://github.com/owner/repo'),
    { code: 'INVALID_GITHUB_PROTOCOL' }
  );
});

test('GitHub: rejects unsupported repository URL paths, queries, and fragments', () => {
  assert.throws(
    () => validateGitHubUrl('https://github.com/owner/repo/tree/main'),
    { code: 'UNSUPPORTED_GITHUB_PATH' }
  );
  assert.throws(
    () => validateGitHubUrl('https://github.com/owner'),
    { code: 'UNSUPPORTED_GITHUB_PATH' }
  );
  assert.throws(
    () => validateGitHubUrl('https://github.com/owner/repo?tab=readme'),
    { code: 'UNSUPPORTED_GITHUB_URL_PARTS' }
  );
});

test('GitHub: rejects redirect to an untrusted host', async () => {
  await assert.rejects(
    () =>
      ingestGithubRepository('https://github.com/owner/repo', {
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://evil.com/owner/repo' },
          }),
      }),
    { code: 'UNTRUSTED_HOST' }
  );
});

test('GitHub: handles failed clone gracefully and returns 400 on invalid URL via API', async () => {
  await assert.rejects(
    () =>
      ingestGithubRepository('https://github.com/owner/missing-repo', {
        fetchImpl: async () => new Response(null, { status: 200 }),
        cloneImpl: async () => {
          throw new Error('fatal: repository not found');
        },
      }),
    { code: 'GIT_CLONE_FAILED', statusCode: 502 }
  );

  const app = createApp();
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/repos/ingest/github`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositoryUrl: 'https://evil.com/owner/repo' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.code, 'UNTRUSTED_HOST');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
