import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeInvestigationResult,
  normalizeResolutionStatus,
} from '../src/utils/bugInvestigationViewModel.js';

test('normalizes full investigation response preserving HIGH evidence vs MEDIUM diagnosis confidence', () => {
  const result = normalizeInvestigationResult({
    summary: 'OAuth mutation checks verified email before login.',
    confidence: 'medium',
    confidenceCalibration: {
      diagnosisConfidence: 'medium',
      evidenceConfidence: 'high',
      rule: 'observed_fact_with_execution_path',
    },
    diagnosticEvidence: [
      { filePath: 'backend/src/auth.py', lineStart: 10, lineEnd: 30, description: 'github_auth' },
      { filePath: 'frontend/src/authQueries.ts', lineStart: 13, lineEnd: 24, description: 'SyncDjangoSession' },
    ],
    contextualEvidence: [
      { filePath: 'backend/pyproject.toml', lineStart: 1, lineEnd: 5, description: 'Manifest' },
    ],
    executionPaths: [
      {
        pathId: 'cl-1',
        kind: 'cross_language',
        provenance: 'graphql_root_field_match',
        resolutionStatus: 'inferred',
        steps: [
          { stage: 'source_operation', filePath: 'frontend/src/authQueries.ts', line: 13, symbol: 'mutation SyncDjangoSession', resolutionStatus: 'resolved' },
          { stage: 'cross_language_link', filePath: 'backend/src/auth.py', line: 10, symbol: 'github_auth', resolutionStatus: 'inferred', requiresAuth: false },
        ],
        missingLinks: ['Endpoint URL configured via env var.'],
      },
      {
        pathId: 'unres-1',
        kind: 'unresolved_cross_language',
        provenance: 'missing_static_link',
        resolutionStatus: 'unresolved',
        steps: [
          { stage: 'source_operation', filePath: 'frontend/src/other.ts', line: 5, symbol: 'GetMissing', resolutionStatus: 'resolved' },
        ],
        missingLinks: ['No matching resolver found.'],
      },
    ],
    relatedFiles: ['backend/src/auth.py', 'frontend/src/authQueries.ts'],
    potentialCauses: [
      { title: 'Email check', kind: 'fact', diagnosticStatus: 'observed_fact', confidence: 'high', explanation: 'Checks primary email.', filePath: 'backend/src/auth.py', lineStart: 12, lineEnd: 15 },
      { title: 'Missing OAuth token', kind: 'root_cause', diagnosticStatus: 'root_cause_candidate', confidence: 'medium', explanation: 'Token may expire.', filePath: 'backend/src/auth.py', lineStart: 16, lineEnd: 20 },
      { title: 'Env var drift', kind: 'configuration_dependent', confidence: 'low', explanation: 'Client ID mismatch.' },
      { title: 'Session cookie', kind: 'runtime_only', confidence: 'low', explanation: 'Browser cookie blocked.' },
      { title: 'Missing logs', kind: 'missing_evidence', confidence: 'low', explanation: 'Need 401 body.' },
      { title: 'Login fails', kind: 'symptom', confidence: 'low', explanation: 'User sees error.' },
      { title: 'Race condition', kind: 'hypothesis', confidence: 'low', explanation: 'Possible double submit.' },
    ],
    aiAvailable: true,
    model: 'gemini-3.5-flash-lite',
  });

  assert.equal(result.diagnosisConfidence, 'medium');
  assert.equal(result.evidenceConfidence, 'high');
  assert.equal(result.calibrationRule, 'observed_fact_with_execution_path');
  assert.equal(result.diagnosticEvidence.length, 2);
  assert.equal(result.contextualEvidence.length, 1);
  assert.equal(result.executionPaths.length, 2);
  assert.equal(result.executionPaths[0].resolutionStatus, 'inferred');
  assert.equal(result.executionPaths[0].steps[0].resolutionStatus, 'resolved');
  assert.equal(result.executionPaths[1].resolutionStatus, 'unresolved');
  assert.equal(result.findingsByKey.fact.length, 1);
  assert.equal(result.findingsByKey.root_cause.length, 1);
  assert.equal(result.findingsByKey.hypothesis.length, 1);
  assert.equal(result.findingsByKey.symptom.length, 1);
  assert.equal(result.findingsByKey.configuration_dependent.length, 1);
  assert.equal(result.findingsByKey.runtime_only.length, 1);
  assert.equal(result.findingsByKey.missing_evidence.length, 1);
});

test('handles missing optional fields and empty execution paths safely', () => {
  const result = normalizeInvestigationResult({
    summary: 'Legacy response',
    confidence: 'low',
    evidence: [
      { filePath: 'package.json', lineStart: 1, lineEnd: 4, description: 'Manifest' },
      { filePath: 'src/index.js', lineStart: 2, lineEnd: 8, description: 'Entrypoint' },
    ],
  });

  assert.equal(result.diagnosisConfidence, 'low');
  assert.equal(result.evidenceConfidence, null);
  assert.equal(result.diagnosticEvidence.length, 1);
  assert.equal(result.diagnosticEvidence[0].filePath, 'src/index.js');
  assert.equal(result.contextualEvidence.length, 1);
  assert.equal(result.contextualEvidence[0].filePath, 'package.json');
  assert.deepEqual(result.executionPaths, []);
  assert.deepEqual(result.relatedFiles, ['src/index.js']);
  assert.equal(normalizeInvestigationResult(null), null);
});

test('normalizes confirmed, resolved, inferred, and unresolved statuses', () => {
  assert.equal(normalizeResolutionStatus('confirmed'), 'confirmed');
  assert.equal(normalizeResolutionStatus('resolved'), 'resolved');
  assert.equal(normalizeResolutionStatus('inferred'), 'inferred');
  assert.equal(normalizeResolutionStatus('anything-else'), 'unresolved');
});
