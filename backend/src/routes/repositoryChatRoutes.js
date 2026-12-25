import { Router } from 'express';
import {
  handleInvestigateBug,
  handleRepositoryChat,
} from '../controllers/repositoryChatController.js';

export function createRepositoryChatRouter(options = {}) {
  const router = Router();
  const limiters = options.limiters || {};
  const aiLimiter = limiters.aiAndAnalysis || ((_req, _res, next) => next());

  router.post('/:repositoryId/chat', aiLimiter, handleRepositoryChat);
  router.post('/:repositoryId/investigate', aiLimiter, handleInvestigateBug);

  return router;
}

export default createRepositoryChatRouter();
