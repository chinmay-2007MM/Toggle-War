import { ingestGithubRepository } from '../services/githubService.js';
import { ingestZipRepository } from '../services/zipService.js';
import { analyzeRepositorySession } from '../services/repositoryGraphService.js';
import { traceRepositoryDataFlow } from '../services/dataFlowTracingService.js';
import { analyzeChangeImpact } from '../services/changeImpactService.js';
import { generateChangePlan } from '../services/changePlanningService.js';
import { readSessionSourceFile } from '../services/repositoryFileService.js';
import {
  beginSessionOperation,
  endSessionOperation,
  getAnalysisJob,
  getIngestionSession,
  getSessionImpactAnalyses,
  getSessionImpactAnalysisById,
  getSessionTraceById,
  getSessionTraces,
  saveAnalysisToSession,
  saveImpactAnalysisToSession,
  saveTraceToSession,
  updateAnalysisJob,
} from '../services/sessionStore.js';

export async function handleGithubIngest(req, res, next) {
  try {
    const { repositoryUrl } = req.body || {};
    const repository = await ingestGithubRepository(repositoryUrl);

    res.status(200).json({
      success: true,
      repository,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleZipIngest(req, res, next) {
  try {
    const repository = await ingestZipRepository(req.file);

    res.status(200).json({
      success: true,
      repository,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleAnalyzeRepository(req, res, next) {
  const { repositoryId } = req.params;
  const session = beginSessionOperation(repositoryId);

  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  try {
    const result = await analyzeRepositorySession(session);
    saveAnalysisToSession(repositoryId, result);
    updateAnalysisJob(repositoryId, {
      status: result.summary.status || 'completed',
      phase: result.summary.status || 'completed',
      totalCodeFiles: result.summary.totalCodeFiles ?? result.summary.analyzedFiles,
      analyzedFiles: result.summary.analyzedFiles,
      pendingFiles: result.summary.pendingFiles ?? 0,
      failedFiles: result.summary.failedFiles,
      percent: 100,
      completedAt: new Date().toISOString(),
      error: null,
    });

    res.status(200).json({
      success: true,
      analysis: result.summary,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleStartRepositoryAnalysis(req, res) {
  const { repositoryId } = req.params;
  const session = beginSessionOperation(repositoryId);

  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  if (session.analysisJob?.status === 'running' || session.analysisJob?.status === 'queued') {
    endSessionOperation(repositoryId);
    res.status(202).json({
      success: true,
      alreadyRunning: true,
      analysisJob: session.analysisJob,
    });
    return;
  }

  const abortController = new AbortController();
  session.analysisAbortController = abortController;
  const startedAt = new Date().toISOString();

  const initialJob = updateAnalysisJob(repositoryId, {
    status: 'queued',
    phase: 'queued',
    totalCodeFiles: 0,
    analyzedFiles: 0,
    pendingFiles: 0,
    failedFiles: 0,
    percent: 0,
    startedAt,
    completedAt: null,
    error: null,
  });

  // Launch bounded incremental analysis in background while holding the active-operation guard
  setImmediate(async () => {
    try {
      updateAnalysisJob(repositoryId, { status: 'running', phase: 'parsing' });
      const result = await analyzeRepositorySession(session, {
        signal: abortController.signal,
        onProgress: (progress) => {
          updateAnalysisJob(repositoryId, {
            status: 'running',
            ...progress,
          });
        },
      });
      saveAnalysisToSession(repositoryId, result);
      updateAnalysisJob(repositoryId, {
        status: result.summary.status || 'completed',
        phase: result.summary.status || 'completed',
        totalCodeFiles: result.summary.totalCodeFiles ?? result.summary.analyzedFiles,
        analyzedFiles: result.summary.analyzedFiles,
        pendingFiles: result.summary.pendingFiles ?? 0,
        failedFiles: result.summary.failedFiles,
        percent: 100,
        completedAt: new Date().toISOString(),
        error: null,
      });
    } catch (err) {
      if (err?.code === 'ANALYSIS_CANCELLED') {
        updateAnalysisJob(repositoryId, {
          status: 'cancelled',
          phase: 'cancelled',
          completedAt: new Date().toISOString(),
          error: 'Analysis cancelled by user.',
        });
      } else {
        updateAnalysisJob(repositoryId, {
          status: 'failed',
          phase: 'failed',
          completedAt: new Date().toISOString(),
          error: err?.message || 'Repository analysis failed.',
        });
      }
    } finally {
      if (session.analysisAbortController === abortController) {
        session.analysisAbortController = null;
      }
      endSessionOperation(repositoryId);
    }
  });

  res.status(202).json({
    success: true,
    repositoryId,
    analysisJob: initialJob,
  });
}

export function handleGetAnalysisStatus(req, res) {
  const { repositoryId } = req.params;
  const session = getIngestionSession(repositoryId);

  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  const job = getAnalysisJob(repositoryId);
  res.status(200).json({
    success: true,
    repositoryId,
    analysisJob: job,
    hasCompletedAnalysis: Boolean(session.graph && session.analysis),
    analysis:
      job.status === 'completed' || job.status === 'partial'
        ? session.analysis
        : null,
  });
}

export function handleCancelRepositoryAnalysis(req, res) {
  const { repositoryId } = req.params;
  const session = getIngestionSession(repositoryId);

  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  if (session.analysisAbortController) {
    session.analysisAbortController.abort();
    updateAnalysisJob(repositoryId, {
      status: 'cancelled',
      phase: 'cancelling',
      error: 'Cancellation requested.',
    });
    res.status(200).json({
      success: true,
      cancelled: true,
      analysisJob: session.analysisJob,
    });
    return;
  }

  res.status(200).json({
    success: true,
    cancelled: false,
    analysisJob: session.analysisJob,
  });
}

export function handleGetRepositoryGraph(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    if (!session.graph) {
      res.status(409).json({
        success: false,
        error: 'Repository has not been analyzed yet. Run POST /analyze first.',
        code: 'ANALYSIS_NOT_READY',
      });
      return;
    }

    res.status(200).json({
      success: true,
      repositoryId,
      graph: session.graph,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetRepositoryAnalysis(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    if (!session.analysis) {
      res.status(409).json({
        success: false,
        error: 'Repository has not been analyzed yet. Run POST /analyze first.',
        code: 'ANALYSIS_NOT_READY',
      });
      return;
    }

    res.status(200).json({
      success: true,
      analysis: session.analysis,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleTraceRepository(req, res, next) {
  const { repositoryId } = req.params;
  const { query } = req.body || {};

  if (typeof query !== 'string' || !query.trim()) {
    res.status(400).json({
      success: false,
      error: 'A non-empty trace query string is required.',
      code: 'INVALID_TRACE_QUERY',
    });
    return;
  }

  const session = beginSessionOperation(repositoryId);
  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  try {
    if (!session.parsedFiles) {
      const result = await analyzeRepositorySession(session);
      saveAnalysisToSession(repositoryId, result);
    }

    const trace = traceRepositoryDataFlow(session, query.trim());
    saveTraceToSession(repositoryId, trace);

    res.status(200).json({
      success: true,
      trace,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleListTraces(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const traces = getSessionTraces(repositoryId);

    if (!traces) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      repositoryId,
      traces,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetTraceById(req, res, next) {
  try {
    const { repositoryId, traceId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const trace = getSessionTraceById(repositoryId, traceId);
    if (!trace) {
      res.status(404).json({
        success: false,
        error: 'Trace not found for this repository session.',
        code: 'TRACE_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      trace,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleImpactAnalysis(req, res, next) {
  const { repositoryId } = req.params;
  const { target } = req.body || {};

  if (!target || typeof target.value !== 'string' || !target.value.trim()) {
    res.status(400).json({
      success: false,
      error: 'A valid target object ({ type, value }) is required.',
      code: 'INVALID_IMPACT_TARGET',
    });
    return;
  }

  const session = beginSessionOperation(repositoryId);
  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  try {
    if (!session.graph) {
      const result = await analyzeRepositorySession(session);
      saveAnalysisToSession(repositoryId, result);
    }

    const impactResult = analyzeChangeImpact(session, target);
    if (impactResult.disambiguationRequired) {
      res.status(200).json({
        success: true,
        disambiguationRequired: true,
        candidates: impactResult.candidates,
      });
      return;
    }

    saveImpactAnalysisToSession(repositoryId, impactResult);

    res.status(200).json({
      success: true,
      disambiguationRequired: false,
      impactAnalysis: impactResult,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleListImpactAnalyses(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const analyses = getSessionImpactAnalyses(repositoryId);

    if (!analyses) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      repositoryId,
      impactAnalyses: analyses,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetImpactAnalysisById(req, res, next) {
  try {
    const { repositoryId, analysisId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const impactAnalysis = getSessionImpactAnalysisById(repositoryId, analysisId);
    if (!impactAnalysis) {
      res.status(404).json({
        success: false,
        error: 'Impact analysis not found for this repository session.',
        code: 'IMPACT_ANALYSIS_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      impactAnalysis,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleGenerateChangePlan(req, res, next) {
  const { repositoryId, analysisId } = req.params;
  const session = beginSessionOperation(repositoryId);

  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  try {
    const impactAnalysis = getSessionImpactAnalysisById(repositoryId, analysisId);
    if (!impactAnalysis) {
      res.status(404).json({
        success: false,
        error: 'Impact analysis not found for this repository session.',
        code: 'IMPACT_ANALYSIS_NOT_FOUND',
      });
      return;
    }

    const plan = await generateChangePlan(impactAnalysis);
    res.status(200).json({
      success: true,
      analysisId,
      plan,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export async function handleGetFileContent(req, res, next) {
  const { repositoryId } = req.params;
  const { path: filePath, startLine, endLine } = req.query || {};

  const session = beginSessionOperation(repositoryId);
  if (!session) {
    res.status(404).json({
      success: false,
      error: 'Repository session not found or expired.',
      code: 'SESSION_NOT_FOUND',
    });
    return;
  }

  try {
    const file = await readSessionSourceFile(session, filePath, {
      startLine,
      endLine,
    });
    res.status(200).json({
      success: true,
      repositoryId,
      file,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}
