import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

const sessions = new Map();

/**
 * Creates a unique, isolated temporary directory for an ingestion session.
 * Never derives directory names from untrusted user input.
 */
export async function createIngestionSession({ name, source }) {
  const id = crypto.randomUUID();
  const tempDir = path.join(env.ingestion.tempDir, id);

  await fs.mkdir(tempDir, { recursive: true });

  const session = {
    id,
    name,
    source,
    status: 'ingesting',
    tempDir,
    createdAt: new Date().toISOString(),
    discovery: null,
    analysis: null,
    graph: null,
    parsedFiles: null,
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
  if (!session) {
    return null;
  }
  session.status = 'completed';
  session.discovery = discovery;
  return session;
}

export function saveAnalysisToSession(
  id,
  { summary, failedFiles, unresolvedDependencies, parsedFiles, graph }
) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  session.analysis = {
    ...summary,
    failedFileDetails: failedFiles,
    unresolvedDependencies,
    analyzedAt: new Date().toISOString(),
  };
  session.graph = graph;
  session.parsedFiles = parsedFiles || [];
  return session;
}

export function saveTraceToSession(id, trace) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  session.traces.set(trace.traceId, trace);
  return trace;
}

export function getSessionTraces(id) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return Array.from(session.traces.values());
}

export function getSessionTraceById(id, traceId) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return session.traces.get(traceId) || null;
}

export function saveImpactAnalysisToSession(id, impactAnalysis) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  session.impactAnalyses.set(impactAnalysis.analysisId, impactAnalysis);
  return impactAnalysis;
}

export function getSessionImpactAnalyses(id) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return Array.from(session.impactAnalyses.values());
}

export function getSessionImpactAnalysisById(id, analysisId) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return session.impactAnalyses.get(analysisId) || null;
}

export function saveReleaseProposalToSession(id, proposal) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  session.releaseProposals.set(proposal.proposalId, proposal);
  return proposal;
}

export function getSessionReleaseProposals(id) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return Array.from(session.releaseProposals.values());
}

export function getSessionReleaseProposalById(id, proposalId) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return session.releaseProposals.get(proposalId) || null;
}

export function saveReleaseExecutionToSession(id, execution) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  session.releaseExecutions.set(execution.executionId, execution);
  return execution;
}

export function getSessionReleaseExecutions(id) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return Array.from(session.releaseExecutions.values());
}

export function getSessionReleaseExecutionById(id, executionId) {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  return session.releaseExecutions.get(executionId) || null;
}

export function getIngestionSession(id) {
  return sessions.get(id) || null;
}

/**
 * Safely removes only the specific session's temporary directory on failure or cleanup.
 * Never touches directories belonging to other active sessions.
 */
export async function cleanupIngestionSession(id) {
  const session = sessions.get(id);
  if (!session) {
    return;
  }

  sessions.delete(id);
  try {
    await fs.rm(session.tempDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup for failed/expired temporary directories
  }
}
