import { Router } from 'express';
import {
  handleGetFlagsmithFeature,
  handleGetFlagsmithFeatureState,
  handleGetFlagsmithStatus,
  handleListFlagsmithEnvironments,
  handleListFlagsmithFeatures,
  handleListFlagsmithProjects,
} from '../controllers/flagsmithController.js';

const router = Router();

router.get('/status', handleGetFlagsmithStatus);
router.get('/projects', handleListFlagsmithProjects);
router.get('/environments', handleListFlagsmithEnvironments);
router.get('/features', handleListFlagsmithFeatures);
router.get('/features/:featureId', handleGetFlagsmithFeature);
router.get('/features/:featureId/state', handleGetFlagsmithFeatureState);

export default router;
