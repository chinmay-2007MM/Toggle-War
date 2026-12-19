import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_MAX_OUTPUT_TOKENS = 1400;

/**
 * Returns safe, non-secret Gemini configuration metadata without making a live API call.
 * Distinguishes between missing config and present-but-unverified config.
 */
export function getGeminiConfigStatus(config = env.gemini) {
  const configured = Boolean(
    config?.isConfigured &&
      typeof config?.apiKey === 'string' &&
      config.apiKey.trim()
  );
  const model =
    typeof config?.model === 'string' && config.model.trim()
      ? config.model.trim()
      : null;

  return {
    configured,
    provider: 'gemini',
    model,
    status: configured ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
    verified: false,
  };
}

export class GeminiServiceError extends Error {
  constructor(message, code = 'GEMINI_ERROR', statusCode = 502) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function sanitizeProviderError(err, apiKey) {
  let msg = typeof err?.message === 'string' ? err.message : 'Gemini request failed.';
  if (apiKey) {
    msg = msg.split(apiKey).join('[REDACTED]');
  }
  return msg.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]');
}

function mapProviderError(err, apiKey) {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  const status = Number(err?.status || err?.statusCode || 0);
  const rawMsg = sanitizeProviderError(err, apiKey);
  const lower = rawMsg.toLowerCase();

  if (err?.code === 'GEMINI_TIMEOUT' || lower.includes('timed out') || lower.includes('abort')) {
    return new GeminiServiceError(
      'Gemini request timed out. Deterministic repository intelligence remains available.',
      'GEMINI_TIMEOUT',
      504
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return new GeminiServiceError(
      'Gemini authentication failed. Verify GEMINI_API_KEY in backend/.env.',
      'GEMINI_AUTH_ERROR',
      502
    );
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  ) {
    return new GeminiServiceError(
      'Gemini free-tier rate limit or quota exceeded. Please wait a moment before retrying.',
      'GEMINI_RATE_LIMIT',
      429
    );
  }

  if (
    status === 404 ||
    status === 503 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('not_found')
  ) {
    return new GeminiServiceError(
      'The configured Gemini model is temporarily unavailable. Deterministic repository intelligence remains available.',
      'GEMINI_UNAVAILABLE',
      503
    );
  }

  if (
    err?.code === 'ENOTFOUND' ||
    err?.code === 'ECONNREFUSED' ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return new GeminiServiceError(
      'Network error while contacting Gemini API. Deterministic repository intelligence remains available.',
      'GEMINI_NETWORK_ERROR',
      503
    );
  }

  return new GeminiServiceError(
    `Gemini request failed: ${rawMsg.slice(0, 200)}`,
    'GEMINI_REQUEST_FAILED',
    502
  );
}

/**
 * Generates a structured text/JSON response from the configured Gemini free-tier model.
 * Never logs or exposes API keys, never retries indefinitely, and never falls back to paid models.
 */
export async function generateGeminiText(
  {
    systemInstruction,
    userPrompt,
    temperature = 0.2,
    maxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS,
    responseMimeType = 'application/json',
    timeoutMs = DEFAULT_TIMEOUT_MS,
  },
  deps = {}
) {
  const apiKey = deps.apiKey !== undefined ? deps.apiKey : env.gemini.apiKey;
  const model = deps.model !== undefined ? deps.model : env.gemini.model;

  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
    throw new GeminiServiceError(
      'Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env.',
      'GEMINI_NOT_CONFIGURED',
      503
    );
  }

  if (!model || typeof model !== 'string' || !model.trim()) {
    throw new GeminiServiceError(
      'Gemini model is not configured.',
      'GEMINI_MODEL_NOT_CONFIGURED',
      503
    );
  }

  let timeoutHandle = null;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      const timeoutErr = new Error('Gemini request timed out');
      timeoutErr.code = 'GEMINI_TIMEOUT';
      reject(timeoutErr);
    }, timeoutMs);
  });

  try {
    const runGeneration = async () => {
      if (typeof deps.generateContent === 'function') {
        return deps.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            temperature,
            maxOutputTokens,
            responseMimeType,
          },
        });
      }

      const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
      return ai.models.generateContent({
        model: model.trim(),
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature,
          maxOutputTokens,
          responseMimeType,
        },
      });
    };

    const response = await Promise.race([runGeneration(), timeoutPromise]);
    const text = typeof response?.text === 'string' ? response.text : '';

    return {
      text,
      model: model.trim(),
      usage: response?.usageMetadata
        ? {
            promptTokens: response.usageMetadata.promptTokenCount ?? null,
            outputTokens: response.usageMetadata.candidatesTokenCount ?? null,
            totalTokens: response.usageMetadata.totalTokenCount ?? null,
          }
        : null,
    };
  } catch (err) {
    throw mapProviderError(err, apiKey);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}
