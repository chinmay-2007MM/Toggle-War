import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const MB = 1024 * 1024;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export function parsePositiveIntEnv(name, rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return defaultValue;
  }
  const trimmed = String(rawValue).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid environment variable ${name}: expected a positive integer.`);
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid environment variable ${name}: expected a positive integer.`);
  }
  return parsed;
}

const organisationApiKey =
  process.env.FLAGSMITH_ORGANISATION_API_KEY ||
  process.env.FLAGSMITH_MANAGEMENT_API_TOKEN ||
  '';

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  ingestion: {
    tempDir: process.env.REPO_TEMP_DIR
      ? path.resolve(process.env.REPO_TEMP_DIR)
      : path.resolve(backendRoot, 'tmp', 'sessions'),
    maxZipSizeBytes: Number(process.env.MAX_ZIP_SIZE_BYTES) || 25 * MB,
    maxZipEntries: Number(process.env.MAX_ZIP_ENTRIES) || 5000,
    maxZipUncompressedBytes: Number(process.env.MAX_ZIP_UNCOMPRESSED_BYTES) || 100 * MB,
    maxDiscoveredFiles: Number(process.env.MAX_DISCOVERED_FILES) || 5000,
    maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_BYTES) || 1 * MB,
    gitCloneTimeoutMs: Number(process.env.GIT_CLONE_TIMEOUT_MS) || 30000,
    sessionTtlMs:
      Number(process.env.SESSION_TTL_MS) > 0
        ? Number(process.env.SESSION_TTL_MS)
        : 60 * 60 * 1000,
    sessionCleanupIntervalMs:
      Number(process.env.SESSION_CLEANUP_INTERVAL_MS) > 0
        ? Number(process.env.SESSION_CLEANUP_INTERVAL_MS)
        : 5 * 60 * 1000,
  },
  llm: {
    provider: process.env.LLM_PROVIDER || 'openai',
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || '',
    isConfigured: Boolean(process.env.LLM_API_KEY),
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    isConfigured: Boolean(process.env.GEMINI_API_KEY),
  },
  flagsmith: {
    enabled: process.env.FLAGSMITH_ENABLED
      ? process.env.FLAGSMITH_ENABLED === 'true'
      : Boolean(organisationApiKey),
    apiUrl: (process.env.FLAGSMITH_API_URL || 'https://api.flagsmith.com').replace(/\/+$/, ''),
    organisationApiKey,
    projectId: process.env.FLAGSMITH_PROJECT_ID || '',
    environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY || '',
    environmentName: process.env.FLAGSMITH_ENVIRONMENT_NAME || '',
    isSdkConfigured: Boolean(process.env.FLAGSMITH_ENVIRONMENT_KEY),
    isManagementConfigured: Boolean(organisationApiKey),
  },
  mongodb: {
    uri: process.env.MONGODB_URI || '',
    isConfigured: Boolean(process.env.MONGODB_URI),
  },
  rateLimits: {
    general: {
      windowMs: parsePositiveIntEnv(
        'RATE_LIMIT_GENERAL_WINDOW_MS',
        process.env.RATE_LIMIT_GENERAL_WINDOW_MS,
        FIFTEEN_MINUTES_MS
      ),
      max: parsePositiveIntEnv(
        'RATE_LIMIT_GENERAL_MAX',
        process.env.RATE_LIMIT_GENERAL_MAX,
        120
      ),
    },
    ingestion: {
      windowMs: parsePositiveIntEnv(
        'RATE_LIMIT_INGESTION_WINDOW_MS',
        process.env.RATE_LIMIT_INGESTION_WINDOW_MS,
        FIFTEEN_MINUTES_MS
      ),
      max: parsePositiveIntEnv(
        'RATE_LIMIT_INGESTION_MAX',
        process.env.RATE_LIMIT_INGESTION_MAX,
        10
      ),
    },
    aiAndAnalysis: {
      windowMs: parsePositiveIntEnv(
        'RATE_LIMIT_AI_WINDOW_MS',
        process.env.RATE_LIMIT_AI_WINDOW_MS,
        FIFTEEN_MINUTES_MS
      ),
      max: parsePositiveIntEnv(
        'RATE_LIMIT_AI_MAX',
        process.env.RATE_LIMIT_AI_MAX,
        20
      ),
    },
    releaseMutations: {
      windowMs: parsePositiveIntEnv(
        'RATE_LIMIT_RELEASE_WINDOW_MS',
        process.env.RATE_LIMIT_RELEASE_WINDOW_MS,
        FIFTEEN_MINUTES_MS
      ),
      max: parsePositiveIntEnv(
        'RATE_LIMIT_RELEASE_MAX',
        process.env.RATE_LIMIT_RELEASE_MAX,
        30
      ),
    },
  },
};
