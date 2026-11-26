import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const MB = 1024 * 1024;

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  ingestion: {
    tempDir: process.env.REPO_TEMP_DIR
      ? path.resolve(process.env.REPO_TEMP_DIR)
      : path.resolve(process.cwd(), 'tmp', 'sessions'),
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
  flagsmith: {
    environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY || '',
    managementApiToken: process.env.FLAGSMITH_MANAGEMENT_API_TOKEN || '',
    projectId: process.env.FLAGSMITH_PROJECT_ID || '',
    environmentId: process.env.FLAGSMITH_ENVIRONMENT_ID || '',
    isSdkConfigured: Boolean(process.env.FLAGSMITH_ENVIRONMENT_KEY),
    isManagementConfigured: Boolean(process.env.FLAGSMITH_MANAGEMENT_API_TOKEN),
  },
  mongodb: {
    uri: process.env.MONGODB_URI || '',
    isConfigured: Boolean(process.env.MONGODB_URI),
  },
};
