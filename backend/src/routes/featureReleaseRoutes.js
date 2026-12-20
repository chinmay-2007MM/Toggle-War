import { Router } from 'express';
import {
  handleApproveReleaseProposal,
  handleCreateReleaseProposal,
  handleExecuteReleaseProposal,
  handleGetApprovalStatus,
  handleGetReleaseAudit,
  handleGetReleaseExecutionById,
  handleGetReleaseProposalById,
  handleInvalidateApproval,
  handleListReleaseExecutions,
  handleListReleaseProposals,
} from '../controllers/featureReleaseController.js';

export function createFeatureReleaseRouter(options = {}) {
  const router = Router();
  const limiters = options.limiters || {};
  const generalLimiter = limiters.general || ((_req, _res, next) => next());
  const releaseLimiter = limiters.releaseMutations || ((_req, _res, next) => next());

  router.post('/:repositoryId/release-proposals', releaseLimiter, handleCreateReleaseProposal);
  router.get('/:repositoryId/release-proposals', generalLimiter, handleListReleaseProposals);
  router.get('/:repositoryId/release-proposals/:proposalId', generalLimiter, handleGetReleaseProposalById);
  router.post(
    '/:repositoryId/release-proposals/:proposalId/approve',
    releaseLimiter,
    handleApproveReleaseProposal
  );
  router.get(
    '/:repositoryId/release-proposals/:proposalId/approval-status',
    generalLimiter,
    handleGetApprovalStatus
  );
  router.post(
    '/:repositoryId/release-proposals/:proposalId/invalidate-approval',
    releaseLimiter,
    handleInvalidateApproval
  );
  router.post(
    '/:repositoryId/release-proposals/:proposalId/execute',
    releaseLimiter,
    handleExecuteReleaseProposal
  );
  router.get('/:repositoryId/release-executions', generalLimiter, handleListReleaseExecutions);
  router.get('/:repositoryId/release-executions/:executionId', generalLimiter, handleGetReleaseExecutionById);
  router.get('/:repositoryId/release-audit', generalLimiter, handleGetReleaseAudit);

  return router;
}

export default createFeatureReleaseRouter();
