import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

const sessions = new Map();
const cleanupInFlight = new Set();

function resolveNowIso(nowMs = Date.now()) {
  return new Date(nowMs).toISOString();
}

export function isPathWithinSessionRoot(targetPath, sessionRoot = env.ingestion.tempDir) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    return false;
  }
  const resolvedRoot = path.resolve(sessionRoot);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget === resolvedRoot) {
    return false;
  }
  const rootWithSep = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
  return resolvedTarget.startsWith(rootWithSep);
}

export function isSessionExpired(
  session,
  nowMs = Date.now(),
  ttlMs = env.ingestion.sessionTtlMs
) {
  if (!session) return true;
  const referenceIso = session.lastActivityAt || session.createdAt;
  const referenceMs = Date.parse(referenceIso);
  if (Number.isNaN(referenceMs)) return true;
  return nowMs - referenceMs >= ttlMs;
}

function touchSession(session, nowMs = Date.now()) {
  if (!session || session.cleaningUp) return;
  session.lastActivityAt = resolveNowIso(nowMs);
}

/**
 * Creates a unique, isolated temporary directory for an ingestion session.
 * Never derives directory names from untrusted user input.
 */
export async function createIngestionSession({ name, source, tempDirRoot, nowMs = Date.now() }) {
  const id = crypto.randomUUID();
  const rootDir = tempDirRoot ? path.resolve(tempDirRoot) : env.ingestion.tempDir;
  const tempDir = path.join(rootDir, id);

  await fs.mkdir(tempDir, { recursive: true });

  const timestamp = resolveNowIso(nowMs);
  const session = {
    id,
    name,
    source,
    status: 'ingesting',
    tempDir,
    createdAt: timestamp,
    lastActivityAt: timestamp,
    activeOperations: 0,
    cleaningUp: false,
    discovery: null,
    analysis: null,
    analysisJob: {
      status: 'idle',
      phase: 'idle',
      totalCodeFiles: 0,
      analyzedFiles: 0,
      pendingFiles: 0,
      failedFiles: 0,
      percent: 0,
      startedAt: null,
      updatedAt: null,
      completedAt: null,
      error: null,
    },
    analysisAbortController: null,
    profile: null,
    graph: null,
    parsedFiles: null,
    chatHistory: [],
    conversationMemory: null,
    traces: new Map(),
    impactAnalyses: new Map(),
    releaseProposals: new Map(),
    releaseApprovals: new Map(),
    releaseExecutions: new Map(),
  };

  sessions.set(id, session);
  return session;
}

export function completeIngestionSession(id, discovery) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.status = 'completed';
  session.discovery = discovery;
  touchSession(session);
  return session;
}

export function saveAnalysisToSession(
  id,
  {
    summary,
    failedFiles,
    unresolvedDependencies,
    parsedFiles,
    architectureSignals,
    crossLanguageLinks,
    graph,
    profile,
    resolutionContext,
  }
) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.analysis = {
    ...summary,
    failedFileDetails: failedFiles,
    unresolvedDependencies,
    profile: profile || null,
    analyzedAt: new Date().toISOString(),
  };
  session.profile = profile || null;
  session.resolutionContext = resolutionContext || null;
  session.architectureSignals = Array.isArray(architectureSignals) ? architectureSignals : [];
  session.crossLanguageLinks = crossLanguageLinks || { links: [], unresolvedOperations: [], capabilities: {} };
  session.graph = graph;
  session.parsedFiles = parsedFiles || [];
  touchSession(session);
  return session;
}

export function saveTraceToSession(id, trace) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.traces.set(trace.traceId, trace);
  touchSession(session);
  return trace;
}

export function getSessionTraces(id) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return Array.from(session.traces.values());
}

export function getSessionTraceById(id, traceId) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return session.traces.get(traceId) || null;
}

export function saveImpactAnalysisToSession(id, impactAnalysis) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.impactAnalyses.set(impactAnalysis.analysisId, impactAnalysis);
  touchSession(session);
  return impactAnalysis;
}

export function getSessionImpactAnalyses(id) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return Array.from(session.impactAnalyses.values());
}

export function getSessionImpactAnalysisById(id, analysisId) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return session.impactAnalyses.get(analysisId) || null;
}

export function saveReleaseProposalToSession(id, proposal) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.releaseProposals.set(proposal.proposalId, proposal);
  touchSession(session);
  return proposal;
}

export function getSessionReleaseProposals(id) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return Array.from(session.releaseProposals.values());
}

export function getSessionReleaseProposalById(id, proposalId) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return session.releaseProposals.get(proposalId) || null;
}

export function saveReleaseExecutionToSession(id, execution) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.releaseExecutions.set(execution.executionId, execution);
  touchSession(session);
  return execution;
}

export function getSessionReleaseExecutions(id) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return Array.from(session.releaseExecutions.values());
}

export function getSessionReleaseExecutionById(id, executionId) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return session.releaseExecutions.get(executionId) || null;
}

export function updateAnalysisJob(id, patch) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }
  session.analysisJob = {
    ...(session.analysisJob || {}),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  touchSession(session);
  return session.analysisJob;
}

export function getAnalysisJob(id) {
  const session = getIngestionSession(id);
  if (!session) {
    return null;
  }
  return session.analysisJob || { status: 'idle', phase: 'idle', percent: 0 };
}

export function getIngestionSession(id, options = {}) {
  const session = sessions.get(id);
  if (!session || session.cleaningUp) {
    return null;
  }

  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? env.ingestion.sessionTtlMs;
  if (isSessionExpired(session, nowMs, ttlMs)) {
    return null;
  }

  if (options.touch !== false) {
    touchSession(session, nowMs);
  }
  return session;
}

export function beginSessionOperation(id, options = {}) {
  const session = getIngestionSession(id, options);
  if (!session) {
    return null;
  }
  session.activeOperations += 1;
  return session;
}

export function endSessionOperation(id) {
  const session = sessions.get(id);
  if (!session) return;
  session.activeOperations = Math.max(0, session.activeOperations - 1);
}

export function listExpiredSessionIds(
  nowMs = Date.now(),
  ttlMs = env.ingestion.sessionTtlMs
) {
  const expired = [];
  for (const [id, session] of sessions.entries()) {
    if (!session.cleaningUp && isSessionExpired(session, nowMs, ttlMs)) {
      expired.push(id);
    }
  }
  return expired;
}

export function hasSessionId(id) {
  return sessions.has(id);
}

/**
 * Safely removes only the specific session's temporary directory and in-memory record.
 * Protects against duplicate cleanup, active operations, out-of-root paths, and
 * filesystem failures (metadata is retained if deletion fails).
 */
export async function cleanupIngestionSession(id, options = {}) {
  if (cleanupInFlight.has(id)) {
    return { cleaned: false, skipped: true, reason: 'CLEANUP_IN_PROGRESS' };
  }

  const session = sessions.get(id);
  if (!session) {
    return { cleaned: false, skipped: true, reason: 'SESSION_NOT_FOUND' };
  }

  if (!options.force && session.activeOperations > 0) {
    return { cleaned: false, skipped: true, reason: 'SESSION_ACTIVE' };
  }

  const sessionRoot = options.sessionRoot ? path.resolve(options.sessionRoot) : env.ingestion.tempDir;
  if (!isPathWithinSessionRoot(session.tempDir, sessionRoot)) {
    return {
      cleaned: false,
      skipped: false,
      reason: 'INVALID_SESSION_PATH',
      error: 'Refusing to delete a path outside the configured session root.',
    };
  }

  const rmImpl = options.rmImpl || fs.rm;
  cleanupInFlight.add(id);
  session.cleaningUp = true;

  try {
    try {
      await rmImpl(path.resolve(session.tempDir), { recursive: true, force: true });
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        session.cleaningUp = false;
        return {
          cleaned: false,
          skipped: false,
          reason: 'FS_CLEANUP_ERROR',
          error: err?.code || 'Filesystem removal failed',
        };
      }
    }

    sessions.delete(id);
    return { cleaned: true, skipped: false, reason: 'CLEANED' };
  } finally {
    cleanupInFlight.delete(id);
  }
}
