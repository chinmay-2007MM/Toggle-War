import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { ingestGithubRepository } from '../src/services/githubService.js';
import { ingestZipRepository } from '../src/services/zipService.js';
import {
  cleanupIngestionSession,
  getIngestionSession,
  hasSessionId,
} from '../src/services/sessionStore.js';
import { runCleanupCycle } from '../src/services/sessionCleanupService.js';

function buildValidZipBuffer() {
  const zip = new AdmZip();
  zip.addFile('src/index.js', Buffer.from('export const ready = true;\n'));
  return zip.toBuffer();
}

async function withTempRoot(fn) {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-ingest-guard-'));
  try {
    await fn(tempRoot);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

test('Ingestion Guards: GitHub ingestion stays protected during async clone and releases guard on success', async () => {
  await withTempRoot(async (tempRoot) => {
    let releaseClone;
    let cloneStartedResolve;
    const cloneStarted = new Promise((r) => { cloneStartedResolve = r; });
    const cloneGate = new Promise((r) => { releaseClone = r; });

    let capturedDir = null;
    const ingestPromise = ingestGithubRepository('https://github.com/example/demo-repo', {
      tempDirRoot: tempRoot,
      fetchImpl: async () => ({ status: 200, headers: new Headers() }),
      cloneImpl: async (_url, targetDir) => {
        capturedDir = targetDir;
        await fs.writeFile(path.join(targetDir, 'index.js'), 'export const x = 1;\n', 'utf8');
        cloneStartedResolve();
        await cloneGate;
      },
    });

    await cloneStarted;
    const sessionId = path.basename(capturedDir);
    const sessionDuring = getIngestionSession(sessionId, { touch: false });
    assert.ok(sessionDuring);
    assert.equal(sessionDuring.activeOperations, 1);

    // Even when TTL is effectively 0ms (expired), cleanup MUST defer while clone is active
    const cycleResult = await runCleanupCycle({
      nowMs: Date.now() + 3600_000,
      ttlMs: 1,
      sessionRoot: tempRoot,
      logger: { warn: () => {} },
    });
    assert.equal(cycleResult.cleaned, 0);
    assert.ok(cycleResult.skipped >= 1);
    assert.equal(hasSessionId(sessionId), true);

    releaseClone();
    const result = await ingestPromise;
    assert.equal(result.id, sessionId);
    assert.equal(result.status, 'completed');

    const sessionAfter = getIngestionSession(sessionId, { touch: false });
    assert.equal(sessionAfter.activeOperations, 0);

    await cleanupIngestionSession(sessionId, { sessionRoot: tempRoot });
  });
});

test('Ingestion Guards: failed GitHub ingestion releases guard first, cleans up session, and preserves original error', async () => {
  await withTempRoot(async (tempRoot) => {
    let createdId = null;

    await assert.rejects(
      () =>
        ingestGithubRepository('https://github.com/example/fail-repo', {
          tempDirRoot: tempRoot,
          fetchImpl: async () => ({ status: 200, headers: new Headers() }),
          cloneImpl: async (_url, targetDir) => {
            createdId = path.basename(targetDir);
            throw new Error('simulated git clone failure');
          },
          cleanupImpl: (id) => cleanupIngestionSession(id, { sessionRoot: tempRoot }),
        }),
      (err) => err.code === 'GIT_CLONE_FAILED' && err.statusCode === 502
    );

    assert.ok(createdId);
    // Session MUST have been cleaned up (not blocked by its own guard!)
    assert.equal(hasSessionId(createdId), false);
    await assert.rejects(() => fs.access(path.join(tempRoot, createdId)), { code: 'ENOENT' });

    // Cleanup error must NOT hide or replace the original GIT_CLONE_FAILED error
    await assert.rejects(
      () =>
        ingestGithubRepository('https://github.com/example/fail-cleanup-repo', {
          tempDirRoot: tempRoot,
          fetchImpl: async () => ({ status: 200, headers: new Headers() }),
          cloneImpl: async (_url, targetDir) => {
            createdId = path.basename(targetDir);
            throw new Error('clone boom');
          },
          cleanupImpl: async () => {
            throw new Error('cleanup exploded');
          },
        }),
      (err) => err.code === 'GIT_CLONE_FAILED' && err.statusCode === 502
    );

    // Ensure guard was still released even though cleanup threw
    const leaked = getIngestionSession(createdId, { touch: false });
    if (leaked) {
      assert.equal(leaked.activeOperations, 0);
      await cleanupIngestionSession(createdId, { sessionRoot: tempRoot });
    }
  });
});

test('Ingestion Guards: ZIP ingestion stays protected during async discovery and releases guard on success', async () => {
  await withTempRoot(async (tempRoot) => {
    let releaseDiscover;
    let discoverStartedResolve;
    const discoverStarted = new Promise((r) => { discoverStartedResolve = r; });
    const discoverGate = new Promise((r) => { releaseDiscover = r; });
    let capturedDir = null;

    const ingestPromise = ingestZipRepository(
      { buffer: buildValidZipBuffer(), originalname: 'demo.zip' },
      {},
      {
        tempDirRoot: tempRoot,
        discoverImpl: async (dir) => {
          capturedDir = dir;
          discoverStartedResolve();
          await discoverGate;
          return {
            totalFiles: 1,
            supportedFiles: 1,
            excludedFiles: 0,
            languages: { javascript: 1 },
            files: [{ relativePath: 'src/index.js', extension: '.js', language: 'javascript', size: 25 }],
          };
        },
      }
    );

    await discoverStarted;
    const sessionId = path.basename(capturedDir);
    const sessionDuring = getIngestionSession(sessionId, { touch: false });
    assert.ok(sessionDuring);
    assert.equal(sessionDuring.activeOperations, 1);

    const cycleResult = await runCleanupCycle({
      nowMs: Date.now() + 3600_000,
      ttlMs: 1,
      sessionRoot: tempRoot,
      logger: { warn: () => {} },
    });
    assert.equal(cycleResult.cleaned, 0);
    assert.ok(cycleResult.skipped >= 1);
    assert.equal(hasSessionId(sessionId), true);

    releaseDiscover();
    const result = await ingestPromise;
    assert.equal(result.id, sessionId);
    assert.equal(getIngestionSession(sessionId, { touch: false }).activeOperations, 0);

    await cleanupIngestionSession(sessionId, { sessionRoot: tempRoot });
  });
});

test('Ingestion Guards: failed ZIP ingestion releases guard, cleans up session, and preserves original error', async () => {
  await withTempRoot(async (tempRoot) => {
    let createdId = null;

    await assert.rejects(
      () =>
        ingestZipRepository(
          { buffer: buildValidZipBuffer(), originalname: 'fail.zip' },
          {},
          {
            tempDirRoot: tempRoot,
            discoverImpl: async (dir) => {
              createdId = path.basename(dir);
              throw new Error('simulated discovery failure');
            },
            cleanupImpl: (id) => cleanupIngestionSession(id, { sessionRoot: tempRoot }),
          }
        ),
      /simulated discovery failure/
    );

    assert.ok(createdId);
    assert.equal(hasSessionId(createdId), false);
    await assert.rejects(() => fs.access(path.join(tempRoot, createdId)), { code: 'ENOENT' });

    // Cleanup error must NOT hide original discovery error
    await assert.rejects(
      () =>
        ingestZipRepository(
          { buffer: buildValidZipBuffer(), originalname: 'fail-cleanup.zip' },
          {},
          {
            tempDirRoot: tempRoot,
            discoverImpl: async (dir) => {
              createdId = path.basename(dir);
              throw new Error('original zip error');
            },
            cleanupImpl: async () => {
              throw new Error('secondary cleanup error');
            },
          }
        ),
      /original zip error/
    );

    const leaked = getIngestionSession(createdId, { touch: false });
    if (leaked) {
      assert.equal(leaked.activeOperations, 0);
      await cleanupIngestionSession(createdId, { sessionRoot: tempRoot });
    }
  });
});
