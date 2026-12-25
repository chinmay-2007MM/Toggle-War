import { askRepositoryAssistant } from '../services/repositoryChatService.js';
import { investigateRepositoryBug } from '../services/codeInvestigationService.js';
import {
  beginSessionOperation,
  endSessionOperation,
} from '../services/sessionStore.js';

export async function handleRepositoryChat(req, res, next) {
  const { repositoryId } = req.params;
  const { question } = req.body || {};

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
    const data = await askRepositoryAssistant(session, question);

    res.status(200).json({
      success: true,
      repositoryId,
      data,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}

export async function handleInvestigateBug(req, res, next) {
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
    const investigation = await investigateRepositoryBug(session, req.body || {});
    res.status(200).json({
      success: true,
      repositoryId,
      investigation,
    });
  } catch (err) {
    next(err);
  } finally {
    endSessionOperation(repositoryId);
  }
}
