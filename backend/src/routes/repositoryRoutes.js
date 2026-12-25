import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import {
  handleAnalyzeRepository,
  handleCancelRepositoryAnalysis,
  handleGenerateChangePlan,
  handleGetAnalysisStatus,
  handleGetFileContent,
  handleGetImpactAnalysisById,
  handleGetRepositoryAnalysis,
  handleGetRepositoryGraph,
  handleGetTraceById,
  handleGithubIngest,
  handleImpactAnalysis,
  handleListImpactAnalyses,
  handleListTraces,
  handleStartRepositoryAnalysis,
  handleTraceRepository,
  handleZipIngest,
} from '../controllers/repositoryController.js';

export function createRepositoryRouter(options = {}) {
  const router = Router();
  const maxZipSizeBytes = options.maxZipSizeBytes ?? env.ingestion.maxZipSizeBytes;
  const limiters = options.limiters || {};
  const generalLimiter = limiters.general || ((_req, _res, next) => next());
  const ingestionLimiter = limiters.ingestion || ((_req, _res, next) => next());
  const aiLimiter = limiters.aiAndAnalysis || ((_req, _res, next) => next());

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxZipSizeBytes,
      files: 1,
    },
  });

  router.post('/ingest/github', ingestionLimiter, handleGithubIngest);
  router.post('/ingest/zip', ingestionLimiter, upload.single('file'), handleZipIngest);
  router.post('/:repositoryId/analyze', aiLimiter, handleAnalyzeRepository);
  router.post('/:repositoryId/analyze/start', aiLimiter, handleStartRepositoryAnalysis);
  router.get('/:repositoryId/analyze/status', generalLimiter, handleGetAnalysisStatus);
  router.post('/:repositoryId/analyze/cancel', generalLimiter, handleCancelRepositoryAnalysis);
  router.get('/:repositoryId/graph', generalLimiter, handleGetRepositoryGraph);
  router.get('/:repositoryId/analysis', generalLimiter, handleGetRepositoryAnalysis);
  router.get('/:repositoryId/files/content', generalLimiter, handleGetFileContent);
  router.post('/:repositoryId/trace', aiLimiter, handleTraceRepository);
  router.get('/:repositoryId/traces', generalLimiter, handleListTraces);
  router.get('/:repositoryId/traces/:traceId', generalLimiter, handleGetTraceById);
  router.post('/:repositoryId/impact-analysis', aiLimiter, handleImpactAnalysis);
  router.get('/:repositoryId/impact-analyses', generalLimiter, handleListImpactAnalyses);
  router.get('/:repositoryId/impact-analyses/:analysisId', generalLimiter, handleGetImpactAnalysisById);
  router.post('/:repositoryId/impact-analyses/:analysisId/plan', aiLimiter, handleGenerateChangePlan);

  return router;
}

export default createRepositoryRouter();
