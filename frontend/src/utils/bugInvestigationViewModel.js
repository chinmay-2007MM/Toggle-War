const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);

const CONTEXTUAL_FILE_RE =
  /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|pyproject\.toml|poetry\.lock|uv\.lock|requirements[\w.-]*\.txt|pipfile(\.lock)?|setup\.py|setup\.cfg|tsconfig(\.[\w-]+)?\.json|jsconfig(\.[\w-]+)?\.json|readme(\.[a-z0-9]+)?|license(\.[a-z0-9]+)?|changelog(\.[a-z0-9]+)?|cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?)$/i;

export function isContextualFilePath(filePath) {
  return CONTEXTUAL_FILE_RE.test(String(filePath || '').replace(/\\/g, '/').trim());
}

function normalizeConfidence(value, fallback = 'low') {
  const lower = String(value || '').toLowerCase().trim();
  return VALID_CONFIDENCE.has(lower) ? lower : fallback;
}

export function normalizeResolutionStatus(status) {
  const lower = String(status || '').toLowerCase().trim();
  if (lower === 'confirmed' || lower === 'resolved') return lower;
  if (lower === 'inferred') return 'inferred';
  return 'unresolved';
}

export const FINDING_GROUPS = [
  { key: 'root_cause', status: 'root_cause_candidate', label: 'Root-Cause Candidates' },
  { key: 'fact', status: 'observed_fact', label: 'Observed Facts' },
  { key: 'hypothesis', status: 'unconfirmed_hypothesis', label: 'Hypotheses' },
  { key: 'symptom', status: 'symptom', label: 'Symptoms' },
  { key: 'configuration_dependent', status: 'configuration_dependent', label: 'Configuration-Dependent' },
  { key: 'runtime_only', status: 'runtime_only', label: 'Runtime-Only Limitations' },
  { key: 'missing_evidence', status: 'missing_evidence', label: 'Missing Evidence' },
];

const STATUS_TO_KEY = new Map(FINDING_GROUPS.map((g) => [g.status, g.key]));
const VALID_KEYS = new Set(FINDING_GROUPS.map((g) => g.key));

/**
 * Safely normalizes an investigation payload from POST /api/repos/:id/investigate.
 * Preserves backend classifications and NEVER promotes HIGH evidence confidence
 * into HIGH diagnosis confidence.
 */
export function normalizeInvestigationResult(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const calibration =
    raw.confidenceCalibration && typeof raw.confidenceCalibration === 'object'
      ? raw.confidenceCalibration
      : null;

  const diagnosisConfidence = normalizeConfidence(
    calibration?.diagnosisConfidence ?? raw.diagnosisConfidence ?? raw.confidence,
    'low'
  );
  const evidenceConfidence =
    calibration?.evidenceConfidence ?? raw.evidenceConfidence
      ? normalizeConfidence(calibration?.evidenceConfidence ?? raw.evidenceConfidence, 'low')
      : null;

  const allEvidence = Array.isArray(raw.evidence)
    ? raw.evidence.filter((e) => e && typeof e.filePath === 'string' && e.filePath.trim())
    : [];

  const hasExplicitDiagnostic = Array.isArray(raw.diagnosticEvidence);
  const hasExplicitContextual = Array.isArray(raw.contextualEvidence);

  const diagnosticEvidence = hasExplicitDiagnostic
    ? raw.diagnosticEvidence.filter((e) => e && typeof e.filePath === 'string' && e.filePath.trim())
    : allEvidence.filter((e) => !isContextualFilePath(e.filePath));

  const contextualEvidence = hasExplicitContextual
    ? raw.contextualEvidence.filter((e) => e && typeof e.filePath === 'string' && e.filePath.trim())
    : allEvidence.filter((e) => isContextualFilePath(e.filePath));

  const executionPaths = Array.isArray(raw.executionPaths)
    ? raw.executionPaths
        .filter((p) => p && typeof p === 'object')
        .map((p, idx) => ({
          pathId: p.pathId || `path-${idx + 1}`,
          kind: p.kind || 'unknown',
          provenance: p.provenance || 'unspecified',
          resolutionStatus: normalizeResolutionStatus(p.resolutionStatus),
          missingLinks: Array.isArray(p.missingLinks)
            ? p.missingLinks.filter((m) => typeof m === 'string' && m.trim())
            : [],
          steps: Array.isArray(p.steps)
            ? p.steps
                .filter((s) => s && typeof s === 'object' && s.filePath)
                .map((s) => ({
                  stage: s.stage || 'step',
                  filePath: s.filePath,
                  line: Number.isFinite(Number(s.line)) ? Number(s.line) : null,
                  symbol: s.symbol || null,
                  relationship: s.relationship || null,
                  provenance: s.provenance || null,
                  resolutionStatus: normalizeResolutionStatus(s.resolutionStatus),
                  requiresAuth: Boolean(s.requiresAuth),
                }))
            : [],
        }))
    : [];

  const executionPathFiles = Array.isArray(raw.executionPathFiles)
    ? raw.executionPathFiles.filter((f) => typeof f === 'string' && f.trim())
    : Array.from(
        new Set(executionPaths.flatMap((p) => p.steps.map((s) => s.filePath).filter(Boolean)))
      );

  const relatedFiles = Array.isArray(raw.relatedFiles)
    ? Array.from(new Set(raw.relatedFiles.filter((f) => typeof f === 'string' && f.trim())))
    : Array.from(
        new Set([
          ...diagnosticEvidence.map((e) => e.filePath),
          ...executionPathFiles,
        ])
      );

  const findingsByKey = Object.fromEntries(FINDING_GROUPS.map((g) => [g.key, []]));
  const rawCauses = Array.isArray(raw.potentialCauses) ? raw.potentialCauses : [];
  for (const cause of rawCauses) {
    if (!cause || typeof cause !== 'object' || !cause.title) continue;
    const rawKind = String(cause.kind || '').toLowerCase().trim();
    const rawStatus = String(cause.diagnosticStatus || '').toLowerCase().trim();
    const key = VALID_KEYS.has(rawKind)
      ? rawKind
      : STATUS_TO_KEY.get(rawStatus) || 'hypothesis';
    findingsByKey[key].push({
      title: cause.title,
      kind: key,
      diagnosticStatus:
        cause.diagnosticStatus ||
        FINDING_GROUPS.find((g) => g.key === key)?.status ||
        'unconfirmed_hypothesis',
      confidence: normalizeConfidence(cause.confidence, 'low'),
      explanation: typeof cause.explanation === 'string' ? cause.explanation : '',
      filePath: typeof cause.filePath === 'string' && cause.filePath.trim() ? cause.filePath.trim() : null,
      lineStart: Number.isFinite(Number(cause.lineStart)) ? Number(cause.lineStart) : null,
      lineEnd: Number.isFinite(Number(cause.lineEnd)) ? Number(cause.lineEnd) : null,
    });
  }

  const stackFramesMatched = Array.isArray(raw.stackFramesMatched)
    ? raw.stackFramesMatched.filter((f) => f && f.matchedPath)
    : [];

  return {
    summary: typeof raw.summary === 'string' ? raw.summary : 'Investigation completed.',
    relevantRoute:
      raw.relevantRoute && typeof raw.relevantRoute === 'object' ? raw.relevantRoute : null,
    diagnosisConfidence,
    evidenceConfidence,
    calibrationRule: calibration?.rule || null,
    confidenceCalibration: calibration,
    diagnosticStatus:
      raw.diagnosticStatus ||
      (findingsByKey.root_cause.length > 0
        ? 'root_cause_candidate'
        : findingsByKey.fact.length > 0
          ? 'observed_fact'
          : findingsByKey.missing_evidence.length > 0
            ? 'missing_evidence'
            : 'unconfirmed_hypothesis'),
    aiAvailable: Boolean(raw.aiAvailable),
    fallbackUsed: Boolean(raw.fallbackUsed),
    model: raw.model || null,
    stackFramesMatched,
    externalFramesCount: Array.isArray(raw.externalFrames) ? raw.externalFrames.length : 0,
    diagnosticEvidence,
    contextualEvidence,
    executionPaths,
    executionPathFiles,
    relatedFiles,
    findingsByKey,
    totalFindings: rawCauses.length,
    debuggingSteps: Array.isArray(raw.debuggingSteps)
      ? raw.debuggingSteps.filter((s) => typeof s === 'string' && s.trim())
      : [],
    missingInformation: Array.isArray(raw.missingInformation)
      ? raw.missingInformation.filter((s) => typeof s === 'string' && s.trim())
      : [],
    limitations: Array.isArray(raw.limitations)
      ? raw.limitations.filter((s) => typeof s === 'string' && s.trim())
      : [],
  };
}
