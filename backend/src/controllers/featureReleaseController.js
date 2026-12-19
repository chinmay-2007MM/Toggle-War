import { createReleaseProposal } from '../services/featureProposalService.js';
import {
  createApproval,
  getApprovalStatus,
  invalidateApproval,
} from '../services/featureApprovalService.js';
import { executeApprovedProposal } from '../services/featureReleaseExecutionService.js';
import { buildAuditTimeline } from '../services/releaseAuditService.js';
import {
  beginSessionOperation,
  endSessionOperation,
  getIngestionSession,
  getSessionReleaseExecutionById,
  getSessionReleaseExecutions,
  getSessionReleaseProposalById,
  getSessionReleaseProposals,
  saveReleaseProposalToSession,
} from '../services/sessionStore.js';

export async function handleCreateReleaseProposal(req, res, next) {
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
    const proposal = await createReleaseProposal(session, req.body);
    saveReleaseProposalToSession(repositoryId, proposal);

    res.status(201).json({
      success: true,
      proposal,
    });
  } catch (err) {
    if (err.code === 'AMBIGUOUS_FEATURE' && err.candidates) {
      res.status(409).json({
        success: false,
        error: err.message,
        code: err.code,
        candidates: err.candidates,
      });
      return;
    }
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleListReleaseProposals(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const proposals = getSessionReleaseProposals(repositoryId);

    if (!proposals) {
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
      proposals,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetReleaseProposalById(req, res, next) {
  try {
    const { repositoryId, proposalId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const proposal = getSessionReleaseProposalById(repositoryId, proposalId);
    if (!proposal) {
      res.status(404).json({
        success: false,
        error: 'Release proposal not found for this repository session.',
        code: 'PROPOSAL_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      proposal,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleApproveReleaseProposal(req, res, next) {
  const { repositoryId, proposalId } = req.params;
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
    // Retrieve proposal strictly from backend session store; ignore frontend operation overrides
    const result = await createApproval(session, proposalId);

    res.status(200).json({
      success: true,
      approval: result.approval,
      approvalToken: result.approvalToken,
      notice: result.notice,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleGetApprovalStatus(req, res, next) {
  try {
    const { repositoryId, proposalId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const approvalStatus = getApprovalStatus(session, proposalId);
    res.status(200).json({
      success: true,
      approvalStatus,
    });
  } catch (err) {
    next(err);
  }
}

export function handleInvalidateApproval(req, res, next) {
  try {
    const { repositoryId, proposalId } = req.params;
    const { reason } = req.body || {};
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const approval = invalidateApproval(
      session,
      proposalId,
      typeof reason === 'string' && reason.trim() ? reason.trim() : undefined
    );

    res.status(200).json({
      success: true,
      approval,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleExecuteReleaseProposal(req, res, next) {
  const { repositoryId, proposalId } = req.params;
  const { approvalToken } = req.body || {};

  if (typeof approvalToken !== 'string' || !approvalToken.trim()) {
    res.status(400).json({
      success: false,
      error: 'approvalToken is required to execute a release proposal.',
      code: 'MISSING_APPROVAL_TOKEN',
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
    const execution = await executeApprovedProposal(session, proposalId, approvalToken);
    const httpStatus = execution.status === 'SUCCESS' ? 200 : 502;

    res.status(httpStatus).json({
      success: execution.status === 'SUCCESS',
      execution,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export function handleListReleaseExecutions(req, res, next) {
  try {
    const { repositoryId } = req.params;
    const executions = getSessionReleaseExecutions(repositoryId);

    if (!executions) {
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
      executions,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetReleaseExecutionById(req, res, next) {
  try {
    const { repositoryId, executionId } = req.params;
    const session = getIngestionSession(repositoryId);

    if (!session) {
      res.status(404).json({
        success: false,
        error: 'Repository session not found or expired.',
        code: 'SESSION_NOT_FOUND',
      });
      return;
    }

    const execution = getSessionReleaseExecutionById(repositoryId, executionId);
    if (!execution) {
      res.status(404).json({
        success: false,
        error: 'Release execution record not found for this repository session.',
        code: 'EXECUTION_NOT_FOUND',
      });
      return;
    }

    res.status(200).json({
      success: true,
      execution,
    });
  } catch (err) {
    next(err);
  }
}

export function handleGetReleaseAudit(req, res, next) {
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

    const { eventType, status, featureName, operation, page, limit } = req.query || {};
    const audit = buildAuditTimeline(session, {
      eventType,
      status,
      featureName,
      operation,
      page,
      limit,
    });

    res.status(200).json({
      success: true,
      repositoryId,
      ...audit,
    });
  } catch (err) {
    next(err);
  }
}
