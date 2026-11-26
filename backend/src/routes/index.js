import { Router } from 'express';
import healthRoutes from './health.routes.js';
import repositoryRoutes from './repositoryRoutes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/repos', repositoryRoutes);

export default router;
