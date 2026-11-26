import { Router } from 'express';
import { getLlmStatus } from '../services/ai/llm.service.js';
import { getFlagsmithStatus } from '../services/flagsmith/flagsmith.service.js';
import { env } from '../config/env.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'repomind-backend',
    version: '0.1.0',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    integrations: {
      llm: getLlmStatus(),
      flagsmith: getFlagsmithStatus(),
      mongodb: {
        configured: env.mongodb.isConfigured,
      },
    },
  });
});

export default router;
