import { Router } from 'express';
import healthRoutes from './health.routes.js';
import repositoryRoutes from './repositoryRoutes.js';
import flagsmithRoutes from './flagsmithRoutes.js';
import featureReleaseRoutes from './featureReleaseRoutes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/repos', repositoryRoutes);
router.use('/repos', featureReleaseRoutes);
router.use('/flagsmith', flagsmithRoutes);

export default router;
