import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const MB = 1024 * 1024;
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
};
