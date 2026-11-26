import { env } from '../config/env.js';
import {
  checkFlagsmithStatus,
  getFeatureStateInEnvironment,
  getFlagsmithFeature,
  listFlagsmithEnvironments,
  listFlagsmithFeatures,
  listFlagsmithProjects,
  listProjectFeaturesWithStates,
} from '../services/flagsmithService.js';

export async function handleGetFlagsmithStatus(_req, res, next) {
  try {
    const status = await checkFlagsmithStatus();
    res.status(200).json({
      success: true,
      flagsmith: status,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleListFlagsmithProjects(_req, res, next) {
  try {
    const projects = await listFlagsmithProjects();
    res.status(200).json({
      success: true,
      projects,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleListFlagsmithEnvironments(req, res, next) {
  try {
    const { projectId } = req.query;
    const environments = await listFlagsmithEnvironments(projectId);
    res.status(200).json({
      success: true,
      projectId: String(projectId),
      environments,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleListFlagsmithFeatures(req, res, next) {
  try {
    const projectId = req.query.projectId || env.flagsmith.projectId;
    const includeStates = req.query.includeStates === 'true';

    const features = includeStates
      ? await listProjectFeaturesWithStates(projectId)
      : await listFlagsmithFeatures(projectId);

    res.status(200).json({
      success: true,
      projectId: String(projectId),
      features,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
}

export async function handleGetFlagsmithFeature(req, res, next) {
  try {
    const { featureId } = req.params;
    const projectId = req.query.projectId || env.flagsmith.projectId;
    const feature = await getFlagsmithFeature(projectId, featureId);

    res.status(200).json({
      success: true,
      feature,
    });
  } catch (err) {
    next(err);
  }
}

export async function handleGetFlagsmithFeatureState(req, res, next) {
  try {
    const { featureId } = req.params;
    const { environmentId } = req.query;
    const state = await getFeatureStateInEnvironment(featureId, environmentId);

    res.status(200).json({
      success: true,
      state,
    });
  } catch (err) {
    next(err);
  }
}
