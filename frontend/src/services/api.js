import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '';

export const apiClient = axios.create({
  baseURL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export async function fetchHealthStatus() {
  const response = await apiClient.get('/api/health');
  return response.data;
}

export async function ingestGithubRepository(repositoryUrl) {
  const response = await apiClient.post('/api/repos/ingest/github', {
    repositoryUrl,
  });
  return response.data;
}

export async function ingestZipRepository(file) {
  const formData = new FormData();
  formData.append('file', file);

  const response = await apiClient.post('/api/repos/ingest/zip', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
}

export async function analyzeRepository(repositoryId) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/analyze`);
  return response.data;
}

export async function fetchRepositoryGraph(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/graph`);
  return response.data;
}

export async function fetchRepositoryAnalysis(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/analysis`);
  return response.data;
}

export async function traceRepositoryFlow(repositoryId, query) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/trace`, {
    query,
  });
  return response.data;
}

export async function fetchRepositoryTraces(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/traces`);
  return response.data;
}

export async function fetchRepositoryTraceById(repositoryId, traceId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/traces/${traceId}`);
  return response.data;
}

export async function runImpactAnalysis(repositoryId, target) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/impact-analysis`, {
    target,
  });
  return response.data;
}

export async function fetchImpactAnalyses(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/impact-analyses`);
  return response.data;
}

export async function generateImpactPlan(repositoryId, analysisId) {
  const response = await apiClient.post(
    `/api/repos/${repositoryId}/impact-analyses/${analysisId}/plan`
  );
  return response.data;
}
