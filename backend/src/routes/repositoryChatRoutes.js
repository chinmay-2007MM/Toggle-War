import { Router } from 'express';
import { handleRepositoryChat } from '../controllers/repositoryChatController.js';

const router = Router();

router.post('/:repositoryId/chat', handleRepositoryChat);

export default router;
