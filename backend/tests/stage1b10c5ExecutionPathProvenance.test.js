import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { investigateRepositoryBug } from '../src/services/codeInvestigationService.js';

async function createTempRepo(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b10c5-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

async function analyzeFixture(files, id = 'sess-1b10c5') {
  const dir = await createTempRepo(files);
  const discovery = await discoverRepositoryFiles(dir);
  const session = {
    id,
    name: 'fixture',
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
  return { dir, session, result };
}

const POLYGLOT_FIXTURE = {
  'backend/pyproject.toml':
    '[project]\nname = "poly"\ndependencies = ["django", "strawberry-graphql"]\n',
  'backend/src/config/urls.py':
    'from django.urls import path, include\nurlpatterns = [path("api/v0/", include("apps.api.urls"))]\n',
  'backend/src/apps/api/urls.py':
    'from django.urls import path\nurlpatterns = [path("health/", lambda r: None)]\n',
  'backend/src/apps/common/search/query_parser.py':
    'class QueryParser:\n    def parse(self, q):\n        return q\n',
  'backend/src/apps/api/rest/v0/structured_search.py':
    'from apps.common.search.query_parser import QueryParser\ndef run_search(q):\n    return QueryParser().parse(q)\n',
  'backend/src/apps/nest/api/internal/mutations/user.py':
    'import strawberry\n@strawberry.type\nclass UserMutations:\n    @strawberry.mutation\n    def github_auth(self):\n        return None\n',
  'backend/src/apps/api/internal/mutations/api_key.py':
    'import strawberry\n@strawberry.type\nclass ApiKeyMutations:\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def create_api_key(self):\n        return None\n',
  'backend/src/apps/mentorship/api/internal/mutations/module.py':
    'import strawberry\n@strawberry.type\nclass ModuleMutations:\n    @strawberry.mutation\n    def create_module(self):\n        return None\n    @strawberry.mutation\n    def assign_issue_to_user(self):\n        return None\n    @strawberry.mutation\n    def unassign_issue_from_user(self):\n        return None\n',
  'backend/src/apps/payments/a.py':
    'import strawberry\n@strawberry.type\nclass PayA:\n    @strawberry.mutation\n    def charge_card(self):\n        return None\n',
  'backend/src/apps/payments/b.py':
    'import strawberry\n@strawberry.type\nclass PayB:\n    @strawberry.mutation\n    def charge_card(self):\n        return None\n',
  'frontend/src/server/queries/authQueries.ts':
    'export const SYNC = gql`mutation SyncDjangoSession { githubAuth { ok } }`;\n',
  'frontend/src/server/queries/apiKeyQueries.ts':
    'export const CREATE_KEY = gql`mutation CreateApiKey { createApiKey { id } }`;\n',
  'frontend/src/server/mutations/moduleMutations.ts':
    'export const CREATE_MODULE = gql`mutation CreateModule { createModule { id } }`;\n',
  'frontend/src/server/queries/issueQueries.ts':
    'export const ASSIGN_ISSUE = gql`mutation AssignIssueToUser { assignIssueToUser { id } }`;\nexport const UNASSIGN_ISSUE = gql`mutation UnassignIssueFromUser { unassignIssueFromUser { id } }`;\n',
  'frontend/src/server/queries/paymentQueries.ts':
    'export const CHARGE = gql`mutation ChargeCard { chargeCard { id } }`;\n',
};

test('Stage 1B.10C.5: OAuth excludes false issueQueries->module.py path while keeping genuine auth path', async () => {
  const { dir, session } = await analyzeFixture(POLYGLOT_FIXTURE, 'sess-1b10c5-oauth');
  try {
    const inv = await investigateRepositoryBug(
      session,
      { description: 'GitHub OAuth login fails or does not sync user session with backend' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );

    const hasValidAuth = inv.executionPaths.some(
      (p) =>
        p.kind === 'cross_language' &&
        p.resolutionStatus === 'inferred' &&
        p.provenance === 'graphql_root_field_match' &&
        p.steps.some((s) => s.filePath === 'frontend/src/server/queries/authQueries.ts') &&
        p.steps.some((s) => s.filePath === 'backend/src/apps/nest/api/internal/mutations/user.py')
    );
    assert.ok(hasValidAuth, 'Expected valid OAuth cross-language execution path');

    const hasFalseIssueModule = inv.executionPaths.some(
      (p) =>
        p.steps.some((s) => s.filePath === 'frontend/src/server/queries/issueQueries.ts') &&
        p.steps.some((s) => s.filePath === 'backend/src/apps/mentorship/api/internal/mutations/module.py')
    );
    assert.equal(hasFalseIssueModule, false, 'False issueQueries->module.py path must not appear in OAuth');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.10C.5: Django routing excludes unrelated api_key and module files from relatedFiles and executionPaths', async () => {
  const { dir, session } = await analyzeFixture(POLYGLOT_FIXTURE, 'sess-1b10c5-routing');
  try {
    const inv = await investigateRepositoryBug(
      session,
      { description: 'Django URL routing returns 404 for API endpoints' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );

    assert.equal(inv.executionPaths.length, 0);
    assert.ok(!inv.relatedFiles.some((f) => f.includes('api_key.py')));
    assert.ok(!inv.relatedFiles.some((f) => f.includes('apiKeyQueries.ts')));
    assert.ok(!inv.relatedFiles.some((f) => f.includes('mutations/module.py')));
    assert.ok(
      inv.relatedFiles.some((f) => f.endsWith('urls.py')),
      `Expected urls.py in relatedFiles, got: ${JSON.stringify(inv.relatedFiles)}`
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.10C.5: API-key, module creation, Python internal import, Python traceback, and ambiguous links work', async () => {
  const { dir, session, result } = await analyzeFixture(POLYGLOT_FIXTURE, 'sess-1b10c5-all');
  try {
    // 1. API-key creation flow preserved
    const keyInv = await investigateRepositoryBug(
      session,
      { description: 'API-key creation fails authorization check' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(
      keyInv.executionPaths.some(
        (p) =>
          p.steps.some((s) => s.filePath === 'frontend/src/server/queries/apiKeyQueries.ts') &&
          p.steps.some((s) => s.filePath === 'backend/src/apps/api/internal/mutations/api_key.py')
      ),
      'Expected apiKeyQueries.ts -> mutations/api_key.py path'
    );

    // 2. Module creation flow preserved
    const modInv = await investigateRepositoryBug(
      session,
      { description: 'Creating a new module fails in the mutation handler' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(
      modInv.executionPaths.some(
        (p) =>
          p.steps.some((s) => s.filePath === 'frontend/src/server/mutations/moduleMutations.ts') &&
          p.steps.some((s) => s.filePath === 'backend/src/apps/mentorship/api/internal/mutations/module.py')
      ),
      'Expected moduleMutations.ts -> mutations/module.py path'
    );

    // 3. Python internal import edge preserved
    const searchEdge = result.graph.edges.find(
      (e) =>
        e.type === 'IMPORTS' &&
        e.source === 'file:backend/src/apps/api/rest/v0/structured_search.py' &&
        e.target === 'file:backend/src/apps/common/search/query_parser.py'
    );
    assert.ok(searchEdge, 'Expected internal IMPORTS edge structured_search.py -> query_parser.py');

    // 4. Python-only traceback investigation works without cross-language links
    const tbInv = await investigateRepositoryBug(
      session,
      {
        description: 'Search parser crashes on empty input',
        stackTrace:
          'Traceback (most recent call last):\n  File "backend/src/apps/common/search/query_parser.py", line 2, in parse\nValueError: bad query',
      },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.equal(tbInv.stackFramesMatched.length, 1);
    assert.equal(tbInv.stackFramesMatched[0].matchedPath, 'backend/src/apps/common/search/query_parser.py');
    assert.ok(Array.isArray(tbInv.diagnosticEvidence));
    assert.ok(Array.isArray(tbInv.contextualEvidence));
    assert.ok(Array.isArray(tbInv.executionPathFiles));
    assert.ok(tbInv.relatedFiles.includes('backend/src/apps/common/search/query_parser.py'));

    // 5. Ambiguous relationship remains unresolved
    const ambigInv = await investigateRepositoryBug(
      session,
      { description: 'chargeCard payment mutation fails' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(
      !ambigInv.executionPaths.some((p) => p.kind === 'cross_language'),
      'Ambiguous resolver must not fabricate a cross-language link'
    );
    assert.ok(
      ambigInv.executionPaths.some(
        (p) =>
          p.kind === 'unresolved_cross_language' &&
          p.resolutionStatus === 'unresolved' &&
          p.steps.some((s) => s.filePath === 'frontend/src/server/queries/paymentQueries.ts')
      ),
      'Ambiguous resolver must be reported as unresolved'
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.10C.5: contextual manifest files are separated from diagnosticEvidence and relatedFiles', async () => {
  const { dir, session } = await analyzeFixture(
    {
      'pyproject.toml': '[project]\nname = "tiny"\nversion = "0.1.0"\n',
      'app.py': 'def run():\n    return 1\n',
    },
    'sess-1b10c5-sep'
  );
  try {
    const inv = await investigateRepositoryBug(
      session,
      { description: 'ZzzUnmatchedComponent fails during startup' },
      {
        geminiDeps: {
          apiKey: 'fake-key-for-mock',
          model: 'gemini-3.5-flash-lite',
          generateContent: async () => ({
            text: JSON.stringify({
              summary: 'Domain mismatch: ZzzUnmatchedComponent is not present in this repository.',
              potentialCauses: [
                {
                  title: 'Domain mismatch',
                  kind: 'missing_evidence',
                  confidence: 'low',
                  explanation: 'No matching implementation exists.',
                },
              ],
              evidence: [
                {
                  filePath: 'pyproject.toml',
                  lineStart: 1,
                  lineEnd: 3,
                  description: 'Python project manifest.',
                },
              ],
              debuggingSteps: ['Verify repository matches the reported service'],
              missingInformation: ['Correct repository or stack trace'],
              confidence: 'low',
            }),
          }),
        },
      }
    );

    assert.equal(inv.aiAvailable, true);
    assert.equal(inv.diagnosticEvidence.length, 0);
    assert.equal(inv.contextualEvidence.length, 1);
    assert.equal(inv.contextualEvidence[0].filePath, 'pyproject.toml');
    assert.ok(!inv.relatedFiles.includes('pyproject.toml'));
    assert.equal(inv.confidence, 'low');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
