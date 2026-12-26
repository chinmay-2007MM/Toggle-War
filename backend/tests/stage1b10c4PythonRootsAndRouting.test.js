import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  discoverPythonSourceRoots,
  resolvePythonImportTarget,
} from '../src/services/pythonParserService.js';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { investigateRepositoryBug } from '../src/services/codeInvestigationService.js';

async function createTempRepo(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b10c4-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

test('Stage 1B.10C.4: discoverPythonSourceRoots supports arbitrary src, nested, and monorepo layouts without test dirs', () => {
  const files = new Set([
    'backend/pyproject.toml',
    'backend/src/apps/common/search/query_parser.py',
    'backend/src/apps/api/rest/v0/structured_search.py',
    'backend/tests/cluster-fuzz-lite/apps/common/search/query_parser.py',
    'services/billing/pyproject.toml',
    'services/billing/src/billing/invoices.py',
    'packages/shared/pyproject.toml',
    'packages/shared/shared_lib/math.py',
  ]);

  const roots = discoverPythonSourceRoots(files);
  assert.ok(roots.includes(''));
  assert.ok(roots.includes('backend/src/'));
  assert.ok(roots.includes('services/billing/src/'));
  assert.ok(roots.includes('packages/shared/'));
  assert.ok(!roots.some((r) => r.includes('tests')));

  // Internal resolves inside backend/src/
  const internal = resolvePythonImportTarget(
    'backend/src/apps/api/rest/v0/structured_search.py',
    'apps.common.search.query_parser',
    files,
    roots
  );
  assert.equal(internal.resolutionStatus, 'resolved');
  assert.equal(internal.targetPath, 'backend/src/apps/common/search/query_parser.py');

  // Monorepo nested src resolves inside services/billing/src/
  const mono = resolvePythonImportTarget(
    'services/billing/src/billing/api.py',
    'billing.invoices',
    files,
    roots
  );
  assert.equal(mono.resolutionStatus, 'resolved');
  assert.equal(mono.targetPath, 'services/billing/src/billing/invoices.py');

  // Package-root layout resolves inside packages/shared/
  const pkg = resolvePythonImportTarget(
    'packages/shared/shared_lib/api.py',
    'shared_lib.math',
    files,
    roots
  );
  assert.equal(pkg.resolutionStatus, 'resolved');
  assert.equal(pkg.targetPath, 'packages/shared/shared_lib/math.py');

  // Genuinely external packages remain external
  const ext1 = resolvePythonImportTarget(
    'backend/src/apps/api/rest/v0/structured_search.py',
    'django.db.models',
    files,
    roots
  );
  assert.equal(ext1.resolutionStatus, 'external');
  assert.equal(ext1.packageName, 'django');

  const ext2 = resolvePythonImportTarget(
    'backend/src/apps/common/search/query_parser.py',
    'pyparsing',
    files,
    roots
  );
  assert.equal(ext2.resolutionStatus, 'external');
  assert.equal(ext2.packageName, 'pyparsing');
});

test('Stage 1B.10C.4: graph builds internal IMPORTS edge across custom src layout, isolates Django routing from SyncDjangoSession, and keeps OAuth paths', async () => {
  const dir = await createTempRepo({
    'srv/pyproject.toml': '[project]\nname = "multi"\ndependencies = ["django", "strawberry-graphql"]\n',
    'srv/src/settings/urls.py':
      'from django.urls import path\nurlpatterns = [path("api/v0/", include("core.urls"))]\n',
    'srv/src/core/search/query_parser.py':
      'import pyparsing\nclass QueryParser:\n    pass\n',
    'srv/src/core/api/structured_search.py':
      'from core.search.query_parser import QueryParser\ndef run_search(q):\n    return QueryParser()\n',
    'srv/src/users/mutations.py':
      'import strawberry\n@strawberry.type\nclass UserMutations:\n    @strawberry.mutation\n    def github_auth(self):\n        return None\n',
    'web/src/authQueries.ts':
      'export const SYNC = gql`mutation SyncDjangoSession { githubAuth { ok } }`;\n',
  });

  try {
    const discovery = await discoverRepositoryFiles(dir);
    const session = {
      id: 'sess-1b10c4',
      name: 'multi',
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

    // 1. Verify internal IMPORTS edge (NOT DEPENDS_ON pkg:core)
    const internalEdge = result.graph.edges.find(
      (e) =>
        e.type === 'IMPORTS' &&
        e.source === 'file:srv/src/core/api/structured_search.py' &&
        e.target === 'file:srv/src/core/search/query_parser.py'
    );
    assert.ok(internalEdge, 'Expected internal IMPORTS edge to query_parser.py');

    // 2. Verify external package pyparsing remains DEPENDS_ON
    const externalEdge = result.graph.edges.find(
      (e) =>
        e.type === 'DEPENDS_ON' &&
        e.source === 'file:srv/src/core/search/query_parser.py' &&
        e.target === 'pkg:pyparsing'
    );
    assert.ok(externalEdge, 'Expected external DEPENDS_ON edge for pyparsing');

    // 3. Pure Django routing MUST NOT leak SyncDjangoSession -> users/mutations.py
    const routingInv = await investigateRepositoryBug(
      session,
      { description: 'Django URL routing returns 404 for API endpoints' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.equal(routingInv.executionPaths.length, 0);

    // 4. GitHub OAuth MUST still preserve SyncDjangoSession -> users/mutations.py
    const oauthInv = await investigateRepositoryBug(
      session,
      { description: 'GitHub OAuth login fails or does not sync user session' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(
      oauthInv.executionPaths.some(
        (p) =>
          p.kind === 'cross_language' &&
          p.steps.some((s) => s.filePath === 'web/src/authQueries.ts') &&
          p.steps.some((s) => s.filePath === 'srv/src/users/mutations.py')
      )
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
