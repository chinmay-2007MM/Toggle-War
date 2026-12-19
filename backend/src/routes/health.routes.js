import { Router } from 'express';
import { getGeminiConfigStatus } from '../services/geminiService.js';
import { getFlagsmithStatus } from '../services/flagsmith/flagsmith.service.js';
import { env } from '../config/env.js';

const router = Router();

router.get('/', (_req, res) => {
  const geminiStatus = getGeminiConfigStatus();

  res.json({
    status: 'ok',
    service: 'repomind-backend',
    version: '0.1.0',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    integrations: {
      gemini: geminiStatus,
      llm: {
        configured: geminiStatus.configured,
        provider: geminiStatus.provider,
        model: geminiStatus.model,
        status: geminiStatus.status,
        verified: geminiStatus.verified,
      },
      flagsmith: getFlagsmithStatus(),
      mongodb: {
        configured: env.mongodb.isConfigured,
      },
    },
  });
});

export default router;
