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

export async function startRepositoryAnalysis(repositoryId) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/analyze/start`);
  return response.data;
}

export async function fetchAnalysisStatus(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/analyze/status`);
  return response.data;
}

export async function cancelRepositoryAnalysis(repositoryId) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/analyze/cancel`);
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

export async function fetchFlagsmithStatus() {
  const response = await apiClient.get('/api/flagsmith/status');
  return response.data;
}

export async function fetchFlagsmithProjects() {
  const response = await apiClient.get('/api/flagsmith/projects');
  return response.data;
}

export async function fetchFlagsmithEnvironments(projectId) {
  const response = await apiClient.get('/api/flagsmith/environments', {
    params: { projectId },
  });
  return response.data;
}

export async function fetchFlagsmithFeatures(projectId, includeStates = true) {
  const response = await apiClient.get('/api/flagsmith/features', {
    params: { projectId, includeStates },
  });
  return response.data;
}

export async function createReleaseProposal(repositoryId, payload) {
  const response = await apiClient.post(
    `/api/repos/${repositoryId}/release-proposals`,
    payload
  );
  return response.data;
}

export async function fetchReleaseProposals(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/release-proposals`);
  return response.data;
}

export async function approveReleaseProposal(repositoryId, proposalId) {
  const response = await apiClient.post(
    `/api/repos/${repositoryId}/release-proposals/${proposalId}/approve`
  );
  return response.data;
}

export async function fetchApprovalStatus(repositoryId, proposalId) {
  const response = await apiClient.get(
    `/api/repos/${repositoryId}/release-proposals/${proposalId}/approval-status`
  );
  return response.data;
}

export async function invalidateProposalApproval(repositoryId, proposalId, reason) {
  const response = await apiClient.post(
    `/api/repos/${repositoryId}/release-proposals/${proposalId}/invalidate-approval`,
    { reason }
  );
  return response.data;
}

export async function executeReleaseProposal(repositoryId, proposalId, approvalToken) {
  const response = await apiClient.post(
    `/api/repos/${repositoryId}/release-proposals/${proposalId}/execute`,
    { approvalToken }
  );
  return response.data;
}

export async function fetchReleaseExecutions(repositoryId) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/release-executions`);
  return response.data;
}

export async function fetchReleaseAudit(repositoryId, params = {}) {
  const response = await apiClient.get(`/api/repos/${repositoryId}/release-audit`, {
    params,
  });
  return response.data;
}

export async function askRepositoryChat(repositoryId, question) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/chat`, {
    question,
  });
  return response.data;
}

export async function fetchRepositoryFileContent(repositoryId, filePath, options = {}) {
  const params = { path: filePath };
  if (options.startLine) params.startLine = options.startLine;
  if (options.endLine) params.endLine = options.endLine;
  const response = await apiClient.get(`/api/repos/${repositoryId}/files/content`, {
    params,
  });
  return response.data;
}

export async function investigateBug(repositoryId, payload) {
  const response = await apiClient.post(`/api/repos/${repositoryId}/investigate`, payload);
  return response.data;
}
