import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  calibrateInvestigationConfidenceWithReason,
  investigateRepositoryBug,
} from '../src/services/codeInvestigationService.js';

async function analyzeFixture(files, id = 'sess-1b112') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b112-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  const discovery = await discoverRepositoryFiles(dir);
  const session = {
    id,
    name: 'calib-fixture',
    source: 'github',
    tempDir: dir,
    discovery,
    traces: new Map(),
    impactAnalyses: new Map(),
  };
  const result = await analyzeRepositorySession(session);
  Object.assign(session, {
    graph: result.graph,
    analysis: result.summary,
    profile: result.profile,
    parsedFiles: result.parsedFiles,
    architectureSignals: result.architectureSignals,
    crossLanguageLinks: result.crossLanguageLinks,
  });
  return { dir, session };
}

const AUTH_FIXTURE = {
  'backend/pyproject.toml':
    '[project]\nname = "auth-app"\ndependencies = ["django", "strawberry-graphql"]\n',
  'backend/src/users/mutations.py':
    'import strawberry\n@strawberry.type\nclass UserMutations:\n    @strawberry.mutation\n    def github_auth(self):\n        # Requires verified primary email\n        return None\n',
  'frontend/src/authQueries.ts':
    'export const SYNC = gql`mutation SyncDjangoSession { githubAuth { ok } }`;\n',
};

function mockRootCauseGemini() {
  return {
    apiKey: 'fake-key-for-mock',
    model: 'gemini-3.5-flash-lite',
    generateContent: async () => ({
      text: JSON.stringify({
        summary: 'github_auth requires a verified primary email.',
        potentialCauses: [
          {
            title: 'Missing verified primary email',
            kind: 'root_cause',
            confidence: 'high',
            explanation: 'Mutation checks primary verified email before login.',
            filePath: 'backend/src/users/mutations.py',
            lineStart: 5,
            lineEnd: 7,
          },
          {
            title: 'Invalid access token',
            kind: 'fact',
            confidence: 'medium',
            explanation: 'Token is validated against GitHub.',
            filePath: 'frontend/src/authQueries.ts',
            lineStart: 1,
            lineEnd: 1,
          },
        ],
        evidence: [
          {
            filePath: 'backend/src/users/mutations.py',
            lineStart: 5,
            lineEnd: 7,
            description: 'github_auth mutation checks email',
          },
          {
            filePath: 'frontend/src/authQueries.ts',
            lineStart: 1,
            lineEnd: 1,
            description: 'SyncDjangoSession mutation',
          },
        ],
        debuggingSteps: ['Inspect failing response body'],
        missingInformation: ['Runtime error message'],
        confidence: 'high',
      }),
    }),
  };
}

test('Stage 1B.11.2: broad symptom without runtime logs caps diagnosisConfidence at MEDIUM while preserving HIGH evidenceConfidence', async () => {
  const { dir, session } = await analyzeFixture(AUTH_FIXTURE, 'sess-1b112-broad');
  try {
    const res = await investigateRepositoryBug(
      session,
      { description: 'GitHub OAuth login fails or does not sync user session with backend' },
      { geminiDeps: mockRootCauseGemini() }
    );

    assert.equal(res.confidence, 'medium');
    assert.equal(res.confidenceCalibration.diagnosisConfidence, 'medium');
    assert.equal(res.confidenceCalibration.evidenceConfidence, 'high');
    assert.equal(
      res.confidenceCalibration.rule,
      'implementation_evidence_without_runtime_confirmation'
    );
    assert.equal(res.confidenceCalibration.hasExplicitError, false);
    assert.equal(res.confidenceCalibration.hasIncidentEvidence, false);
    assert.equal(res.potentialCauses[0].diagnosticStatus, 'root_cause_candidate');
    assert.equal(res.potentialCauses[1].diagnosticStatus, 'observed_fact');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.11.2: explicit matching runtime error enables HIGH diagnosisConfidence', async () => {
  const { dir, session } = await analyzeFixture(AUTH_FIXTURE, 'sess-1b112-explicit');
  try {
    const res = await investigateRepositoryBug(
      session,
      {
        description: 'GitHub OAuth login fails',
        errorMessage: 'No verified primary email found for GitHub account',
      },
      { geminiDeps: mockRootCauseGemini() }
    );

    assert.equal(res.confidence, 'high');
    assert.equal(res.confidenceCalibration.diagnosisConfidence, 'high');
    assert.equal(res.confidenceCalibration.evidenceConfidence, 'high');
    assert.equal(res.confidenceCalibration.hasExplicitError, true);
    assert.equal(res.confidenceCalibration.hasIncidentEvidence, true);
    assert.equal(res.confidenceCalibration.rule, 'multi_source_supported_root_cause');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.11.2: direct calibration unit check preserves HIGH for traceback-backed and explicit-error cases', () => {
  const base = {
    requestedConfidence: 'high',
    summary: 'Root cause identified in parser.',
    evidence: [
      { filePath: 'src/views.py', lineStart: 10, lineEnd: 12 },
      { filePath: 'src/parser.py', lineStart: 5, lineEnd: 8 },
    ],
    potentialCauses: [
      { kind: 'root_cause', filePath: 'src/parser.py', lineStart: 5, lineEnd: 8 },
    ],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 10, pendingFiles: 0 } } },
  };

  const withoutIncident = calibrateInvestigationConfidenceWithReason({
    ...base,
    matchedFrames: [],
    hasExplicitError: false,
  });
  assert.equal(withoutIncident.diagnosisConfidence, 'medium');
  assert.equal(withoutIncident.evidenceConfidence, 'high');

  const withTraceback = calibrateInvestigationConfidenceWithReason({
    ...base,
    matchedFrames: [{ matchedPath: 'src/parser.py', line: 6 }],
    hasExplicitError: false,
  });
  assert.equal(withTraceback.diagnosisConfidence, 'high');
  assert.equal(withTraceback.evidenceConfidence, 'high');
  assert.equal(withTraceback.rule, 'traceback_backed_root_cause');
});
