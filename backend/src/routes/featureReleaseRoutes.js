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

const router = Router();

router.post('/:repositoryId/release-proposals', handleCreateReleaseProposal);
router.get('/:repositoryId/release-proposals', handleListReleaseProposals);
router.get('/:repositoryId/release-proposals/:proposalId', handleGetReleaseProposalById);
router.post('/:repositoryId/release-proposals/:proposalId/approve', handleApproveReleaseProposal);
router.get('/:repositoryId/release-proposals/:proposalId/approval-status', handleGetApprovalStatus);
router.post(
  '/:repositoryId/release-proposals/:proposalId/invalidate-approval',
  handleInvalidateApproval
);
router.post('/:repositoryId/release-proposals/:proposalId/execute', handleExecuteReleaseProposal);
router.get('/:repositoryId/release-executions', handleListReleaseExecutions);
router.get('/:repositoryId/release-executions/:executionId', handleGetReleaseExecutionById);
router.get('/:repositoryId/release-audit', handleGetReleaseAudit);

export default router;
