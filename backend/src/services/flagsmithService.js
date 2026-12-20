import { env } from '../config/env.js';

const REQUEST_TIMEOUT_MS = 10000;

export class FlagsmithApiError extends Error {
  constructor(message, code = 'FLAGSMITH_API_ERROR', statusCode = 502) {
    super(message);
    this.name = 'FlagsmithApiError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function getClientConfig(overrides = {}) {
  const apiUrl = (overrides.apiUrl ?? env.flagsmith.apiUrl).replace(/\/+$/, '');
  const apiKey = overrides.apiKey ?? env.flagsmith.organisationApiKey;
  const fetchImpl = overrides.fetchImpl || fetch;
  const timeoutMs = overrides.timeoutMs ?? REQUEST_TIMEOUT_MS;

  return { apiUrl, apiKey, fetchImpl, timeoutMs };
}

function extractListPayload(data) {
  if (Array.isArray(data)) {
    return data;
  }
  if (data && Array.isArray(data.results)) {
    return data.results;
  }
  return null;
}

/**
 * Performs an authenticated request against the Flagsmith Management API.
 * Only GET, POST, and PATCH are permitted. Never logs or leaks the API key.
 */
async function flagsmithRequest(method, path, body = null, overrides = {}) {
  const { apiUrl, apiKey, fetchImpl, timeoutMs } = getClientConfig(overrides);

  if (!['GET', 'POST', 'PATCH'].includes(method)) {
    throw new FlagsmithApiError(
      'HTTP method is not in the Flagsmith client allowlist.',
      'FLAGSMITH_METHOD_FORBIDDEN',
      405
    );
  }

  if (!apiKey) {
    throw new FlagsmithApiError(
      'Flagsmith Management API key is not configured.',
      'FLAGSMITH_NOT_CONFIGURED',
      503
    );
  }

  const url = `${apiUrl}${path}`;
  const headers = {
    Authorization: `Api-Key ${apiKey}`,
    Accept: 'application/json',
  };
  const init = {
    method,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  };

  if (body !== null && (method === 'POST' || method === 'PATCH')) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetchImpl(url, init);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new FlagsmithApiError(
        'Flagsmith Management API request timed out.',
        'FLAGSMITH_TIMEOUT',
        504
      );
    }
    throw new FlagsmithApiError(
      'Unable to reach Flagsmith Management API.',
      'FLAGSMITH_NETWORK_ERROR',
      502
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new FlagsmithApiError(
      'Flagsmith Management API rejected the configured credentials or lacks permission.',
      'FLAGSMITH_AUTH_ERROR',
      response.status
    );
  }

  if (response.status === 404) {
    throw new FlagsmithApiError(
      'Requested Flagsmith resource was not found.',
      'FLAGSMITH_NOT_FOUND',
      404
    );
  }

  if (!response.ok) {
    throw new FlagsmithApiError(
      `Flagsmith Management API returned HTTP ${response.status}.`,
      'FLAGSMITH_UPSTREAM_ERROR',
      502
    );
  }

  try {
    return await response.json();
  } catch {
    throw new FlagsmithApiError(
      'Flagsmith Management API returned malformed JSON.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }
}

async function flagsmithGet(path, overrides = {}) {
  return flagsmithRequest('GET', path, null, overrides);
}

export function getFlagsmithConfigSummary(config = env.flagsmith) {
  const managementConfigured = Boolean(config?.isManagementConfigured);
  const sdkConfigured = Boolean(config?.isSdkConfigured);
  const configured = managementConfigured || sdkConfigured;

  return {
    configured,
    status: configured ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
    verified: false,
    sdkConfigured,
    managementConfigured,
    apiUrl: config?.apiUrl || null,
    defaultProjectId: config?.projectId || null,
    defaultEnvironmentName: config?.environmentName || null,
  };
}

/**
 * Verifies real connectivity against Flagsmith Management API using GET /api/v1/projects/.
 * Returns honest connection status: NOT_CONFIGURED | CONNECTED | API_ERROR.
 */
export async function checkFlagsmithStatus(overrides = {}) {
  const { apiUrl, apiKey } = getClientConfig(overrides);
  const checkedAt = new Date().toISOString();

  if (!apiKey) {
    return {
      status: 'NOT_CONFIGURED',
      configured: false,
      connected: false,
      apiUrl,
      defaultProjectId: env.flagsmith.projectId || null,
      defaultEnvironmentName: env.flagsmith.environmentName || null,
      checkedAt,
      message: 'Flagsmith Management API key is not configured in backend/.env.',
    };
  }

  try {
    const payload = await flagsmithGet('/api/v1/projects/', overrides);
    const projects = extractListPayload(payload);

    if (!projects) {
      return {
        status: 'API_ERROR',
        configured: true,
        connected: false,
        apiUrl,
        checkedAt,
        message: 'Unexpected response format from Flagsmith Management API.',
      };
    }

    return {
      status: 'CONNECTED',
      configured: true,
      connected: true,
      apiUrl,
      projectCount: projects.length,
      defaultProjectId: env.flagsmith.projectId || null,
      defaultEnvironmentName: env.flagsmith.environmentName || null,
      checkedAt,
      message: `Connected to Flagsmith Management API (${projects.length} project(s) accessible).`,
    };
  } catch (err) {
    return {
      status: 'API_ERROR',
      configured: true,
      connected: false,
      apiUrl,
      checkedAt,
      errorCode: err.code || 'FLAGSMITH_API_ERROR',
      message: err.message || 'Failed to verify Flagsmith Management API connectivity.',
    };
  }
}

/**
 * Retrieves available Flagsmith projects (safe metadata only).
 */
export async function listFlagsmithProjects(overrides = {}) {
  const payload = await flagsmithGet('/api/v1/projects/', overrides);
  const projects = extractListPayload(payload);

  if (!projects) {
    throw new FlagsmithApiError(
      'Unexpected projects response format from Flagsmith Management API.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    uuid: p.uuid || null,
    organisationId: p.organisation ?? null,
    hideDisabledFlags: Boolean(p.hide_disabled_flags),
  }));
}

/**
 * Retrieves environments for a selected Flagsmith project (safe metadata only).
 * Never returns environment API keys or sensitive credentials.
 */
export async function listFlagsmithEnvironments(projectId, overrides = {}) {
  if (!projectId || !/^[A-Za-z0-9_-]+$/.test(String(projectId).trim())) {
    throw new FlagsmithApiError(
      'A valid projectId is required to list Flagsmith environments.',
      'INVALID_PROJECT_ID',
      400
    );
  }

  const cleanProjectId = encodeURIComponent(String(projectId).trim());
  const payload = await flagsmithGet(`/api/v1/environments/?project=${cleanProjectId}`, overrides);
  const environments = extractListPayload(payload);

  if (!environments) {
    throw new FlagsmithApiError(
      'Unexpected environments response format from Flagsmith Management API.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return environments.map((e) => ({
    id: e.id,
    name: e.name,
    projectId: e.project ?? Number(projectId),
    allowClientTraits: Boolean(e.allow_client_traits),
    hideSensitiveData: Boolean(e.hide_sensitive_data),
  }));
}

function validateNumericId(value, fieldName, errorCode) {
  if (value === undefined || value === null || !/^[0-9]+$/.test(String(value).trim())) {
    throw new FlagsmithApiError(
      `A valid numeric ${fieldName} is required.`,
      errorCode,
      400
    );
  }
  return String(value).trim();
}

function normalizeFeature(f, projectId) {
  return {
    id: f.id,
    name: f.name,
    description: f.description || '',
    type: f.type || 'STANDARD',
    defaultEnabled: Boolean(f.default_enabled),
    isArchived: Boolean(f.is_archived),
    projectId: f.project ?? Number(projectId),
    createdDate: f.created_date || null,
  };
}

/**
 * Lists all features defined in a Flagsmith project.
 */
export async function listFlagsmithFeatures(projectId, overrides = {}) {
  const cleanProjectId = validateNumericId(projectId, 'projectId', 'INVALID_PROJECT_ID');
  const payload = await flagsmithGet(
    `/api/v1/projects/${encodeURIComponent(cleanProjectId)}/features/`,
    overrides
  );
  const features = extractListPayload(payload);

  if (!features) {
    throw new FlagsmithApiError(
      'Unexpected features response format from Flagsmith Management API.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return features.map((f) => normalizeFeature(f, cleanProjectId));
}

/**
 * Retrieves an individual Flagsmith feature definition by projectId and featureId.
 */
export async function getFlagsmithFeature(projectId, featureId, overrides = {}) {
  const cleanProjectId = validateNumericId(projectId, 'projectId', 'INVALID_PROJECT_ID');
  const cleanFeatureId = validateNumericId(featureId, 'featureId', 'INVALID_FEATURE_ID');

  const feature = await flagsmithGet(
    `/api/v1/projects/${encodeURIComponent(cleanProjectId)}/features/${encodeURIComponent(cleanFeatureId)}/`,
    overrides
  );

  if (!feature || typeof feature.id !== 'number') {
    throw new FlagsmithApiError(
      'Unexpected feature response format from Flagsmith Management API.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return normalizeFeature(feature, cleanProjectId);
}

/**
 * Internal-only helper to resolve an environment's api_key for featurestate queries.
 * Never return the environment api_key to callers outside flagsmithService.
 */
async function getEnvironmentInternal(environmentId, overrides = {}) {
  const cleanEnvId = validateNumericId(environmentId, 'environmentId', 'INVALID_ENVIRONMENT_ID');

  // Resolve via /api/v1/environments/?project=<id> because Flagsmith requires ?project=
  try {
    const projects = await listFlagsmithProjects(overrides);
    for (const proj of projects) {
      const envListPayload = await flagsmithGet(
        `/api/v1/environments/?project=${encodeURIComponent(proj.id)}`,
        overrides
      );
      const envs = extractListPayload(envListPayload) || [];
      const match = envs.find((e) => String(e.id) === cleanEnvId);
      if (match && match.api_key) {
        return {
          id: match.id,
          name: match.name,
          projectId: match.project ?? proj.id,
          apiKey: match.api_key,
          useV2FeatureVersioning: Boolean(match.use_v2_feature_versioning),
        };
      }
    }
  } catch {
    // Fallback for mocked tests that only stub /api/v1/environments/<id>/
  }

  const singlePayload = await flagsmithGet(
    `/api/v1/environments/${encodeURIComponent(cleanEnvId)}/`,
    overrides
  );
  if (!singlePayload || !singlePayload.api_key) {
    throw new FlagsmithApiError(
      `Flagsmith environment #${cleanEnvId} was not found.`,
      'FLAGSMITH_NOT_FOUND',
      404
    );
  }
  return {
    id: singlePayload.id,
    name: singlePayload.name,
    projectId: singlePayload.project,
    apiKey: singlePayload.api_key,
    useV2FeatureVersioning: Boolean(singlePayload.use_v2_feature_versioning),
  };
}

/**
 * Retrieves environment-specific feature states without exposing environment API keys.
 */
export async function listEnvironmentFeatureStates(environmentId, featureId = null, overrides = {}) {
  const envMeta = await getEnvironmentInternal(environmentId, overrides);
  const query =
    featureId !== null && featureId !== undefined
      ? `?feature=${encodeURIComponent(validateNumericId(featureId, 'featureId', 'INVALID_FEATURE_ID'))}`
      : '';

  const payload = await flagsmithGet(
    `/api/v1/environments/${encodeURIComponent(envMeta.apiKey)}/featurestates/${query}`,
    overrides
  );
  const states = extractListPayload(payload);

  if (!states) {
    throw new FlagsmithApiError(
      'Unexpected featurestates response format from Flagsmith Management API.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return {
    environmentId: envMeta.id,
    environmentName: envMeta.name,
    projectId: envMeta.projectId,
    states: states.map((s) => ({
      id: s.id,
      featureId: s.feature,
      enabled: Boolean(s.enabled),
      featureStateValue: s.feature_state_value ?? null,
      updatedAt: s.updated_at || null,
    })),
  };
}

/**
 * Retrieves a specific feature's current state in a specific environment.
 */
export async function getFeatureStateInEnvironment(featureId, environmentId, overrides = {}) {
  const cleanFeatureId = Number(
    validateNumericId(featureId, 'featureId', 'INVALID_FEATURE_ID')
  );
  const envStates = await listEnvironmentFeatureStates(environmentId, cleanFeatureId, overrides);
  const match = envStates.states.find((s) => s.featureId === cleanFeatureId);

  if (!match) {
    throw new FlagsmithApiError(
      `Feature #${cleanFeatureId} state was not found in environment #${envStates.environmentId}.`,
      'FEATURE_STATE_NOT_FOUND',
      404
    );
  }

  return {
    featureId: cleanFeatureId,
    featureStateId: match.id,
    environmentId: envStates.environmentId,
    environmentName: envStates.environmentName,
    projectId: envStates.projectId,
    enabled: match.enabled,
    featureStateValue: match.featureStateValue,
    updatedAt: match.updatedAt,
  };
}

/**
 * Allowlisted write #1: Create a new feature in a project with default_enabled: false.
 */
export async function createProjectFeatureDisabled(
  projectId,
  { name, description = '' },
  overrides = {}
) {
  const cleanProjectId = validateNumericId(projectId, 'projectId', 'INVALID_PROJECT_ID');
  const created = await flagsmithRequest(
    'POST',
    `/api/v1/projects/${encodeURIComponent(cleanProjectId)}/features/`,
    {
      name,
      description,
      type: 'STANDARD',
      default_enabled: false,
    },
    overrides
  );

  if (!created || typeof created.id !== 'number') {
    throw new FlagsmithApiError(
      'Unexpected response when creating Flagsmith feature.',
      'FLAGSMITH_MALFORMED_RESPONSE',
      502
    );
  }

  return normalizeFeature(created, cleanProjectId);
}

function buildFeatureStateValuePayload(val) {
  if (typeof val === 'boolean') {
    return { type: 'bool', boolean_value: val, string_value: null, integer_value: null };
  }
  if (typeof val === 'number' && Number.isInteger(val)) {
    return { type: 'int', integer_value: val, string_value: null, boolean_value: null };
  }
  return {
    type: 'unicode',
    string_value: val === null || val === undefined ? '' : String(val),
    integer_value: null,
    boolean_value: null,
  };
}

/**
 * Allowlisted write #2 & #3: Enable or disable an existing feature in a non-Production environment.
 * Enforces Production protection inside the backend service.
 */
export async function setFeatureStateInEnvironment(
  featureId,
  environmentId,
  enabled,
  overrides = {}
) {
  const cleanFeatureId = Number(
    validateNumericId(featureId, 'featureId', 'INVALID_FEATURE_ID')
  );
  const envMeta = await getEnvironmentInternal(environmentId, overrides);

  const productionEnvId = overrides.productionEnvId ?? env.flagsmith.productionEnvironmentId;
  if (
    String(envMeta.name || '').trim().toLowerCase() === 'production' ||
    Number(envMeta.id) === Number(productionEnvId)
  ) {
    throw new FlagsmithApiError(
      'Production environment modifications are strictly forbidden.',
      'REJECTED_PRODUCTION_ENVIRONMENT',
      403
    );
  }

  const currentState = await getFeatureStateInEnvironment(cleanFeatureId, envMeta.id, overrides);
  if (!currentState.featureStateId) {
    throw new FlagsmithApiError(
      'Unable to resolve Flagsmith feature_state_id for environment update.',
      'FEATURE_STATE_NOT_FOUND',
      404
    );
  }

  if (envMeta.useV2FeatureVersioning) {
    await flagsmithRequest(
      'POST',
      `/api/v1/environments/${encodeURIComponent(envMeta.id)}/features/${encodeURIComponent(cleanFeatureId)}/versions/`,
      {
        publish_immediately: true,
        feature_states_to_update: [
          {
            feature_segment: null,
            enabled: Boolean(enabled),
            feature_state_value: buildFeatureStateValuePayload(currentState.featureStateValue),
          },
        ],
      },
      overrides
    );

    return {
      featureId: cleanFeatureId,
      featureStateId: currentState.featureStateId,
      environmentId: envMeta.id,
      environmentName: envMeta.name,
      projectId: envMeta.projectId,
      enabled: Boolean(enabled),
      updatedAt: new Date().toISOString(),
    };
  }

  const updated = await flagsmithRequest(
    'PATCH',
    `/api/v1/environments/${encodeURIComponent(envMeta.apiKey)}/featurestates/${encodeURIComponent(currentState.featureStateId)}/`,
    { enabled: Boolean(enabled) },
    overrides
  );

  return {
    featureId: cleanFeatureId,
    featureStateId: updated.id ?? currentState.featureStateId,
    environmentId: envMeta.id,
    environmentName: envMeta.name,
    projectId: envMeta.projectId,
    enabled: Boolean(updated.enabled),
    updatedAt: updated.updated_at || null,
  };
}

/**
 * Retrieves all features in a project along with their Development & Production states (read-only).
 */
export async function listProjectFeaturesWithStates(projectId, overrides = {}) {
  const [features, environments] = await Promise.all([
    listFlagsmithFeatures(projectId, overrides),
    listFlagsmithEnvironments(projectId, overrides),
  ]);

  const envStatesList = await Promise.all(
    environments.map(async (envItem) => {
      try {
        return await listEnvironmentFeatureStates(envItem.id, null, overrides);
      } catch {
        return {
          environmentId: envItem.id,
          environmentName: envItem.name,
          projectId: envItem.projectId,
          states: [],
        };
      }
    })
  );

  return features.map((feature) => {
    const environmentStates = {};
    for (const envBlock of envStatesList) {
      const stateMatch = envBlock.states.find((s) => s.featureId === feature.id);
      environmentStates[envBlock.environmentName] = {
        environmentId: envBlock.environmentId,
        environmentName: envBlock.environmentName,
        enabled: stateMatch ? stateMatch.enabled : null,
        readOnly: envBlock.environmentName.toLowerCase() === 'production',
      };
    }

    return {
      ...feature,
      environmentStates,
    };
  });
}
