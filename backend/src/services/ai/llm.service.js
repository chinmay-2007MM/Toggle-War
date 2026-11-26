import { env } from '../../config/env.js';

/**
 * LLM Service Interface
 * Provides a provider-agnostic boundary for AI reasoning, explanations, and planning.
 * External credentials are not required in Phase 1.
 */
export function getLlmStatus() {
  return {
    configured: env.llm.isConfigured,
    provider: env.llm.provider,
    model: env.llm.model || null,
  };
}

export async function generateStructuredAnalysis() {
  if (!env.llm.isConfigured) {
    const error = new Error(
      'LLM provider is not configured. Set LLM_API_KEY in backend/.env to enable AI-assisted reasoning.'
    );
    error.code = 'LLM_NOT_CONFIGURED';
    error.statusCode = 503;
    throw error;
  }

  throw new Error('LLM provider integration will be implemented in Phase 2.');
}
