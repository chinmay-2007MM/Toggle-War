import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  beginSessionOperation,
  cleanupIngestionSession,
  createIngestionSession,
  endSessionOperation,
  getIngestionSession,
  hasSessionId,
  isPathWithinSessionRoot,
  isSessionExpired,
  listExpiredSessionIds,
} from '../src/services/sessionStore.js';
import { handleAnalyzeRepository } from '../src/controllers/repositoryController.js';
import {
  isSessionCleanupRunning,
  reconcileOrphanedSessionDirs,
  runCleanupCycle,
  startSessionCleanupService,
  stopSessionCleanupService,
} from '../src/services/sessionCleanupService.js';

async function withTempRoot(fn) {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-session-test-'));
  try {
    await fn(tempRoot);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

test('Session Lifecycle: records creation and lastActivity timestamps and updates activity on access', async () => {
  await withTempRoot(async (tempRoot) => {
    const t0 = 1_700_000_000_000;
    const t1 = t0 + 10_000;
    const session = await createIngestionSession({
      name: 'ts-test',
      source: 'zip',
      tempDirRoot: tempRoot,
      nowMs: t0,
    });

    try {
      assert.equal(session.createdAt, new Date(t0).toISOString());
      assert.equal(session.lastActivityAt, new Date(t0).toISOString());

      const retrieved = getIngestionSession(session.id, { nowMs: t1, ttlMs: 60_000 });
      assert.ok(retrieved);
      assert.equal(retrieved.lastActivityAt, new Date(t1).toISOString());
      assert.equal(retrieved.createdAt, new Date(t0).toISOString());
    } finally {
      await cleanupIngestionSession(session.id, { sessionRoot: tempRoot, force: true });
    }
  });
});

test('Session Lifecycle: remains active before TTL and expires after inactivity', async () => {
  await withTempRoot(async (tempRoot) => {
    const t0 = 1_700_000_000_000;
    const ttlMs = 60_000;
    const session = await createIngestionSession({
      name: 'ttl-test',
      source: 'zip',
      tempDirRoot: tempRoot,
      nowMs: t0,
    });

    try {
      assert.equal(isSessionExpired(session, t0 + 59_999, ttlMs), false);
      assert.ok(getIngestionSession(session.id, { nowMs: t0 + 59_999, ttlMs, touch: false }));

      assert.equal(isSessionExpired(session, t0 + 60_000, ttlMs), true);
      assert.equal(getIngestionSession(session.id, { nowMs: t0 + 60_000, ttlMs }), null);
      assert.ok(listExpiredSessionIds(t0 + 60_000, ttlMs).includes(session.id));
    } finally {
      await cleanupIngestionSession(session.id, { sessionRoot: tempRoot, force: true });
    }
  });
});

test('Session Cleanup: removes temp directory and in-memory record on successful cleanup', async () => {
  await withTempRoot(async (tempRoot) => {
    const session = await createIngestionSession({
      name: 'clean-test',
      source: 'zip',
      tempDirRoot: tempRoot,
    });
    const markerFile = path.join(session.tempDir, 'hello.js');
    await fs.writeFile(markerFile, 'export const ok = true;', 'utf8');

    const result = await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
    assert.equal(result.cleaned, true);
    assert.equal(result.reason, 'CLEANED');
    assert.equal(hasSessionId(session.id), false);

    await assert.rejects(() => fs.access(session.tempDir), { code: 'ENOENT' });
  });
});

test('Session Cleanup: handles missing directory idempotently', async () => {
  await withTempRoot(async (tempRoot) => {
    const session = await createIngestionSession({
      name: 'missing-dir-test',
      source: 'zip',
      tempDirRoot: tempRoot,
    });
    await fs.rm(session.tempDir, { recursive: true, force: true });

    const result = await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
    assert.equal(result.cleaned, true);
    assert.equal(hasSessionId(session.id), false);
  });
});

test('Session Cleanup: retains session metadata when filesystem removal fails', async () => {
  await withTempRoot(async (tempRoot) => {
    const session = await createIngestionSession({
      name: 'fs-err-test',
      source: 'zip',
      tempDirRoot: tempRoot,
    });

    try {
      const result = await cleanupIngestionSession(session.id, {
        sessionRoot: tempRoot,
        rmImpl: async () => {
          const err = new Error('Permission denied');
          err.code = 'EACCES';
          throw err;
        },
      });

      assert.equal(result.cleaned, false);
      assert.equal(result.reason, 'FS_CLEANUP_ERROR');
      assert.equal(result.error, 'EACCES');
      assert.equal(hasSessionId(session.id), true);
    } finally {
      await cleanupIngestionSession(session.id, { sessionRoot: tempRoot, force: true });
    }
  });
});

test('Session Cleanup: prevents duplicate concurrent cleanup and protects active operations', async () => {
  await withTempRoot(async (tempRoot) => {
    const session = await createIngestionSession({
      name: 'conc-test',
      source: 'zip',
      tempDirRoot: tempRoot,
    });

    // Active operation protection
    assert.ok(beginSessionOperation(session.id));
    const skippedActive = await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
    assert.equal(skippedActive.cleaned, false);
    assert.equal(skippedActive.skipped, true);
    assert.equal(skippedActive.reason, 'SESSION_ACTIVE');
    endSessionOperation(session.id);

    // Duplicate concurrent cleanup prevention
    let releaseRm;
    const gate = new Promise((resolve) => {
      releaseRm = resolve;
    });
    let rmCalls = 0;

    const first = cleanupIngestionSession(session.id, {
      sessionRoot: tempRoot,
      rmImpl: async () => {
        rmCalls += 1;
        await gate;
      },
    });
    const second = await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
    assert.equal(second.cleaned, false);
    assert.equal(second.skipped, true);
    assert.equal(second.reason, 'CLEANUP_IN_PROGRESS');

    releaseRm();
    const firstResult = await first;
    assert.equal(firstResult.cleaned, true);
    assert.equal(rmCalls, 1);
  });
});

test('Session Cleanup: refuses to delete paths outside the configured session root', async () => {
  await withTempRoot(async (tempRoot) => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-outside-'));
    try {
      assert.equal(isPathWithinSessionRoot(outsideDir, tempRoot), false);
      assert.equal(isPathWithinSessionRoot(tempRoot, tempRoot), false);
      assert.equal(isPathWithinSessionRoot(path.join(tempRoot, 'child'), tempRoot), true);

      const session = await createIngestionSession({
        name: 'outside-guard',
        source: 'zip',
        tempDirRoot: tempRoot,
      });
      session.tempDir = outsideDir;

      const result = await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
      assert.equal(result.cleaned, false);
      assert.equal(result.reason, 'INVALID_SESSION_PATH');
      assert.equal(hasSessionId(session.id), true);
      // Confirm outsideDir was NOT deleted
      await fs.access(outsideDir);

      // Restore valid path to clean up test record safely
      session.tempDir = path.join(tempRoot, session.id);
      await cleanupIngestionSession(session.id, { sessionRoot: tempRoot, force: true });
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });
});

test('Session Cleanup Service: handles multiple cycles and isolates per-session failures', async () => {
  await withTempRoot(async (tempRoot) => {
    const t0 = 1_700_000_000_000;
    const ttlMs = 1_000;
    const silentLogger = { warn: () => {} };

    const s1 = await createIngestionSession({ name: 's1', source: 'zip', tempDirRoot: tempRoot, nowMs: t0 });
    const s2 = await createIngestionSession({ name: 's2', source: 'zip', tempDirRoot: tempRoot, nowMs: t0 });

    const cycle1 = await runCleanupCycle({
      nowMs: t0 + 2_000,
      ttlMs,
      sessionRoot: tempRoot,
      logger: silentLogger,
      rmImpl: async (targetPath) => {
        if (targetPath === path.resolve(s1.tempDir)) {
          const e = new Error('Busy');
          e.code = 'EBUSY';
          throw e;
        }
        await fs.rm(targetPath, { recursive: true, force: true });
      },
    });

    assert.equal(cycle1.cleaned, 1);
    assert.equal(cycle1.failed, 1);
    assert.equal(hasSessionId(s1.id), true);
    assert.equal(hasSessionId(s2.id), false);

    // Next cycle succeeds for s1 once transient error resolves
    const cycle2 = await runCleanupCycle({
      nowMs: t0 + 3_000,
      ttlMs,
      sessionRoot: tempRoot,
      logger: silentLogger,
    });
    assert.equal(cycle2.cleaned, 1);
    assert.equal(cycle2.failed, 0);
    assert.equal(hasSessionId(s1.id), false);
  });
});

test('Session Cleanup Service: starts idempotently, stops cleanly, and reconciles only old UUID dirs', async () => {
  await withTempRoot(async (tempRoot) => {
    const oldUuid = '11111111-1111-4111-8111-111111111111';
    const unrelatedDir = 'keep-this-folder';
    await fs.mkdir(path.join(tempRoot, oldUuid), { recursive: true });
    await fs.mkdir(path.join(tempRoot, unrelatedDir), { recursive: true });

    const reconciled = await reconcileOrphanedSessionDirs({
      sessionRoot: tempRoot,
      ttlMs: 1_000,
      nowMs: Date.now() + 10_000,
      logger: { warn: () => {} },
    });
    assert.equal(reconciled.removed, 1);
    await assert.rejects(() => fs.access(path.join(tempRoot, oldUuid)), { code: 'ENOENT' });
    await fs.access(path.join(tempRoot, unrelatedDir));

    const handle1 = startSessionCleanupService({
      intervalMs: 60_000,
      reconcileOnStart: false,
      sessionRoot: tempRoot,
    });
    const handle2 = startSessionCleanupService({
      intervalMs: 60_000,
      reconcileOnStart: false,
      sessionRoot: tempRoot,
    });
    assert.equal(isSessionCleanupRunning(), true);
    assert.equal(handle1.isRunning, true);
    assert.equal(handle2.isRunning, true);

    stopSessionCleanupService();
    assert.equal(isSessionCleanupRunning(), false);
  });
});

test('Operation Guards: long-running and concurrent operations defer cleanup until all finish', async () => {
  await withTempRoot(async (tempRoot) => {
    const t0 = 1_700_000_000_000;
    const ttlMs = 1_000;
    const silentLogger = { warn: () => {} };

    const session = await createIngestionSession({
      name: 'concurrent-ops',
      source: 'zip',
      tempDirRoot: tempRoot,
      nowMs: t0,
    });

    // Two concurrent operations hold independent guards
    const op1 = beginSessionOperation(session.id, { nowMs: t0 + 100, ttlMs });
    const op2 = beginSessionOperation(session.id, { nowMs: t0 + 200, ttlMs });
    assert.ok(op1 && op2);
    assert.equal(session.activeOperations, 2);

    // Even after TTL passes, cleanup defers because activeOperations > 0
    const cycleWhileBothActive = await runCleanupCycle({
      nowMs: t0 + 5_000,
      ttlMs,
      sessionRoot: tempRoot,
      logger: silentLogger,
    });
    assert.equal(cycleWhileBothActive.cleaned, 0);
    assert.equal(cycleWhileBothActive.skipped, 1);
    assert.equal(hasSessionId(session.id), true);

    // First operation finishes -> still 1 active -> cleanup MUST still defer
    endSessionOperation(session.id);
    assert.equal(session.activeOperations, 1);

    const cycleWhileOneActive = await runCleanupCycle({
      nowMs: t0 + 5_000,
      ttlMs,
      sessionRoot: tempRoot,
      logger: silentLogger,
    });
    assert.equal(cycleWhileOneActive.cleaned, 0);
    assert.equal(cycleWhileOneActive.skipped, 1);
    assert.equal(hasSessionId(session.id), true);

    // Second operation finishes -> expired session is now cleaned on next cycle
    endSessionOperation(session.id);
    assert.equal(session.activeOperations, 0);

    const cycleAfterAllDone = await runCleanupCycle({
      nowMs: t0 + 5_000,
      ttlMs,
      sessionRoot: tempRoot,
      logger: silentLogger,
    });
    assert.equal(cycleAfterAllDone.cleaned, 1);
    assert.equal(hasSessionId(session.id), false);
    await assert.rejects(() => fs.access(session.tempDir), { code: 'ENOENT' });
  });
});

test('Operation Guards: new operation cannot acquire session while cleanup is in progress', async () => {
  await withTempRoot(async (tempRoot) => {
    const session = await createIngestionSession({
      name: 'during-cleanup',
      source: 'zip',
      tempDirRoot: tempRoot,
    });

    let releaseRm;
    const gate = new Promise((resolve) => {
      releaseRm = resolve;
    });

    const cleanupPromise = cleanupIngestionSession(session.id, {
      sessionRoot: tempRoot,
      rmImpl: async () => {
        await gate;
      },
    });

    // While cleanup is in progress, beginSessionOperation must reject acquisition
    assert.equal(beginSessionOperation(session.id), null);

    releaseRm();
    const res = await cleanupPromise;
    assert.equal(res.cleaned, true);
  });
});

test('Operation Guards: controller releases guard on exception and preserves 404 compatibility', async () => {
  await withTempRoot(async (tempRoot) => {
    // Missing session -> 404 SESSION_NOT_FOUND
    let missingStatus = null;
    let missingBody = null;
    await handleAnalyzeRepository(
      { params: { repositoryId: 'no-such-id' } },
      {
        status(code) {
          missingStatus = code;
          return this;
        },
        json(payload) {
          missingBody = payload;
          return this;
        },
      },
      (err) => {
        throw err;
      }
    );
    assert.equal(missingStatus, 404);
    assert.equal(missingBody.code, 'SESSION_NOT_FOUND');

    // Valid session whose analyze throws (missing tempDir / bad discovery entry) still releases guard
    const session = await createIngestionSession({
      name: 'ctrl-exception',
      source: 'zip',
      tempDirRoot: tempRoot,
    });
    session.discovery = {
      files: [{ relativePath: 'src/missing.js', extension: '.js' }],
    };
    // Force a thrown error by deleting the tempDir? No, analyze catches readFile errors.
    // Instead trigger an exception in res.json() after acquire.
    let forwardedErr = null;
    await handleAnalyzeRepository(
      { params: { repositoryId: session.id } },
      {
        status() {
          return this;
        },
        json() {
          throw new Error('simulated response failure');
        },
      },
      (err) => {
        forwardedErr = err;
      }
    );

    assert.ok(forwardedErr);
    assert.equal(forwardedErr.message, 'simulated response failure');
    assert.equal(session.activeOperations, 0);

    await cleanupIngestionSession(session.id, { sessionRoot: tempRoot });
    assert.equal(hasSessionId(session.id), false);
  });
});
