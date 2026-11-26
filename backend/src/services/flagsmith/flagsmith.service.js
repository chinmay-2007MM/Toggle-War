import { env } from '../../config/env.js';

/**
 * Flagsmith Service Interface
 * Encapsulates both feature-flag evaluation and Management API operations.
 * Sensitive Management API credentials never leave the backend.
 */
export function getFlagsmithStatus() {
  return {
    sdkConfigured: env.flagsmith.isSdkConfigured,
    managementConfigured: env.flagsmith.isManagementConfigured,
  };
}

export async function evaluateFlag(flagName, defaultValue = false) {
  if (!env.flagsmith.isSdkConfigured) {
    return {
      flagName,
      enabled: defaultValue,
      source: 'default_unconfigured',
    };
  }

  throw new Error('Flagsmith SDK evaluation will be wired in Phase 4.');
}

export async function proposeFlagChange() {
  if (!env.flagsmith.isManagementConfigured) {
    const error = new Error(
      'Flagsmith Management API is not configured. Set FLAGSMITH_MANAGEMENT_API_TOKEN in backend/.env.'
    );
    error.code = 'FLAGSMITH_NOT_CONFIGURED';
    error.statusCode = 503;
    throw error;
  }

  throw new Error('Flagsmith Management API execution will be wired in Phase 4.');
}
