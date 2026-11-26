import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import {
  handleAnalyzeRepository,
  handleGenerateChangePlan,
  handleGetImpactAnalysisById,
  handleGetRepositoryAnalysis,
  handleGetRepositoryGraph,
  handleGetTraceById,
  handleGithubIngest,
  handleImpactAnalysis,
  handleListImpactAnalyses,
  handleListTraces,
  handleTraceRepository,
  handleZipIngest,
} from '../controllers/repositoryController.js';

export function createRepositoryRouter(options = {}) {
  const router = Router();
  const maxZipSizeBytes = options.maxZipSizeBytes ?? env.ingestion.maxZipSizeBytes;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxZipSizeBytes,
      files: 1,
    },
  });

  router.post('/ingest/github', handleGithubIngest);
  router.post('/ingest/zip', upload.single('file'), handleZipIngest);
  router.post('/:repositoryId/analyze', handleAnalyzeRepository);
  router.get('/:repositoryId/graph', handleGetRepositoryGraph);
  router.get('/:repositoryId/analysis', handleGetRepositoryAnalysis);
  router.post('/:repositoryId/trace', handleTraceRepository);
  router.get('/:repositoryId/traces', handleListTraces);
  router.get('/:repositoryId/traces/:traceId', handleGetTraceById);
  router.post('/:repositoryId/impact-analysis', handleImpactAnalysis);
  router.get('/:repositoryId/impact-analyses', handleListImpactAnalyses);
  router.get('/:repositoryId/impact-analyses/:analysisId', handleGetImpactAnalysisById);
  router.post('/:repositoryId/impact-analyses/:analysisId/plan', handleGenerateChangePlan);

  return router;
}

export default createRepositoryRouter();
