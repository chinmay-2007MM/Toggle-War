import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

function assertValidLimiterConfig(category, config) {
  if (!config || typeof config !== 'object') {
    throw new Error(`Invalid rate limiter config for ${category}.`);
  }
  if (!Number.isSafeInteger(config.windowMs) || config.windowMs <= 0) {
    throw new Error(`Invalid windowMs for ${category} rate limiter: expected a positive integer.`);
  }
  if (!Number.isSafeInteger(config.max) || config.max <= 0) {
    throw new Error(`Invalid max for ${category} rate limiter: expected a positive integer.`);
  }
}

/**
 * Builds an independent in-memory rate limiter using express-rate-limit's default
 * IPv6-safe req.ip key generator. Does not trust arbitrary forwarded IP headers.
 */
export function createCategoryRateLimiter(category, { windowMs, max, code, message }) {
  assertValidLimiterConfig(category, { windowMs, max });

  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: message,
        code,
      });
    },
  });
}

/**
 * Creates independent rate limiter instances for each API risk category.
 * Calling this per app instance ensures isolated counters in tests.
 */
export function createApiRateLimiters(overrides = {}) {
  const generalCfg = { ...env.rateLimits.general, ...overrides.general };
  const ingestionCfg = { ...env.rateLimits.ingestion, ...overrides.ingestion };
  const aiCfg = { ...env.rateLimits.aiAndAnalysis, ...overrides.aiAndAnalysis };
  const releaseCfg = { ...env.rateLimits.releaseMutations, ...overrides.releaseMutations };

  return {
    general: createCategoryRateLimiter('general', {
      ...generalCfg,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many API requests. Please slow down and try again later.',
    }),
    ingestion: createCategoryRateLimiter('ingestion', {
      ...ingestionCfg,
      code: 'INGESTION_RATE_LIMIT_EXCEEDED',
      message: 'Repository ingestion rate limit exceeded. Please wait before ingesting another repository.',
    }),
    aiAndAnalysis: createCategoryRateLimiter('aiAndAnalysis', {
      ...aiCfg,
      code: 'AI_ANALYSIS_RATE_LIMIT_EXCEEDED',
      message: 'AI and analysis rate limit exceeded. Please wait before running more analysis or chat requests.',
    }),
    releaseMutations: createCategoryRateLimiter('releaseMutations', {
      ...releaseCfg,
      code: 'RELEASE_RATE_LIMIT_EXCEEDED',
      message: 'Release action rate limit exceeded. Please wait before attempting more release operations.',
    }),
  };
}
