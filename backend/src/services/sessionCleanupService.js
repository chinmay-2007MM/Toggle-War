import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import {
  cleanupIngestionSession,
  hasSessionId,
  isPathWithinSessionRoot,
  listExpiredSessionIds,
} from './sessionStore.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cleanupTimer = null;
let cycleInFlight = false;

/**
 * Runs a single cleanup pass over expired in-memory sessions.
 * One failed cleanup never stops subsequent sessions from being processed.
 */
export async function runCleanupCycle(options = {}) {
  if (cycleInFlight) {
    return { checked: 0, cleaned: 0, skipped: 1, failed: 0, errors: [] };
  }

  cycleInFlight = true;
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? env.ingestion.sessionTtlMs;
  const logger = options.logger || console;

  const summary = {
    checked: 0,
    cleaned: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  try {
    const expiredIds = listExpiredSessionIds(nowMs, ttlMs);
    summary.checked = expiredIds.length;

    for (const id of expiredIds) {
      try {
        const result = await cleanupIngestionSession(id, {
          sessionRoot: options.sessionRoot,
          rmImpl: options.rmImpl,
        });

        if (result.cleaned) {
          summary.cleaned += 1;
        } else if (result.skipped) {
          summary.skipped += 1;
        } else {
          summary.failed += 1;
          summary.errors.push({ sessionId: id, reason: result.reason });
          logger.warn(
            `[session-cleanup] Failed to clean session ${id}: ${result.reason}`
          );
        }
      } catch (err) {
        summary.failed += 1;
        summary.errors.push({ sessionId: id, reason: err?.code || 'UNEXPECTED_ERROR' });
        logger.warn(
          `[session-cleanup] Unexpected error cleaning session ${id}: ${err?.code || 'UNKNOWN'}`
        );
      }
    }

    return summary;
  } finally {
    cycleInFlight = false;
  }
}

/**
 * Conservative startup reconciliation: removes only untracked UUID-named directories
 * directly under sessionRoot that are older than TTL. Never touches unrelated files.
 */
export async function reconcileOrphanedSessionDirs(options = {}) {
  const sessionRoot = options.sessionRoot
    ? path.resolve(options.sessionRoot)
    : env.ingestion.tempDir;
  const ttlMs = options.ttlMs ?? env.ingestion.sessionTtlMs;
  const nowMs = options.nowMs ?? Date.now();
  const logger = options.logger || console;

  let removed = 0;
  let entries;
  try {
    entries = await fs.readdir(sessionRoot, { withFileTypes: true });
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { removed: 0 };
    }
    logger.warn(`[session-cleanup] Unable to scan session root: ${err?.code || 'UNKNOWN'}`);
    return { removed: 0 };
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (!UUID_REGEX.test(entry.name)) continue;
    if (hasSessionId(entry.name)) continue;

    const candidatePath = path.join(sessionRoot, entry.name);
    if (!isPathWithinSessionRoot(candidatePath, sessionRoot)) continue;

    try {
      const stat = await fs.stat(candidatePath);
      if (nowMs - stat.mtimeMs < ttlMs) continue;
      await fs.rm(candidatePath, { recursive: true, force: true });
      removed += 1;
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        logger.warn(
          `[session-cleanup] Failed to reconcile orphaned dir ${entry.name}: ${err?.code || 'UNKNOWN'}`
        );
      }
    }
  }

  return { removed };
}

export function startSessionCleanupService(options = {}) {
  if (cleanupTimer) {
    return {
      isRunning: true,
      stop: stopSessionCleanupService,
      runNow: () => runCleanupCycle(options),
    };
  }

  const intervalMs = options.intervalMs ?? env.ingestion.sessionCleanupIntervalMs;

  if (options.reconcileOnStart !== false) {
    reconcileOrphanedSessionDirs(options).catch(() => {
      // Non-fatal startup reconciliation error already logged safely
    });
  }

  cleanupTimer = setInterval(() => {
    runCleanupCycle(options).catch(() => {
      // Cycle errors are handled and logged per session
    });
  }, intervalMs);

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return {
    isRunning: true,
    stop: stopSessionCleanupService,
    runNow: () => runCleanupCycle(options),
  };
}

export function stopSessionCleanupService() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

export function isSessionCleanupRunning() {
  return Boolean(cleanupTimer);
}
