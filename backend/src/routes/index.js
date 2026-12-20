import { Router } from 'express';
import healthRoutes from './health.routes.js';
import { createRepositoryRouter } from './repositoryRoutes.js';
import flagsmithRoutes from './flagsmithRoutes.js';
import { createFeatureReleaseRouter } from './featureReleaseRoutes.js';
import { createRepositoryChatRouter } from './repositoryChatRoutes.js';
import { createApiRateLimiters } from '../middleware/rateLimit.js';

export function createApiRouter(options = {}) {
  const router = Router();
  const limiters = options.rateLimiters || createApiRateLimiters();

  // Health endpoint is intentionally exempt from rate limiting
  router.use('/health', healthRoutes);

  router.use('/repos', createRepositoryRouter({ limiters }));
  router.use('/repos', createFeatureReleaseRouter({ limiters }));
  router.use('/repos', createRepositoryChatRouter({ limiters }));
  router.use('/flagsmith', limiters.general, flagsmithRoutes);

  return router;
}

export default createApiRouter();
