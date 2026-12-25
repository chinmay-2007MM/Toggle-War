import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';
import { investigateRepositoryBug } from '../src/services/codeInvestigationService.js';

async function createPolyglotBugRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b10b-'));
  const files = {
    'README.md': '# DemoHub\n\nPolyglot Django + React application.\n',
    'backend/pyproject.toml': '[project]\nname = "demohub"\ndependencies = ["django>=5.0", "strawberry-graphql"]\n',
    'backend/src/settings/base.py':
      'INSTALLED_APPS = ["apps.api", "apps.core"]\nROOT_URLCONF = "settings.urls"\nAUTH_USER_MODEL = "core.User"\nCSRF_COOKIE_NAME = "csrftoken"\n',
    'backend/src/settings/urls.py':
      'from django.urls import include, path\nurlpatterns = [path("api/v0/", include("apps.api.urls"))]\n',
    'backend/src/apps/api/urls.py':
      'from django.urls import path\nurlpatterns = []\n',
    'backend/src/apps/api/internal/mutations/api_key.py':
      'import strawberry\n@strawberry.type\nclass ApiKeyMutations:\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def create_api_key(self):\n        return None\n',
    'backend/src/apps/mentorship/api/internal/mutations/module.py':
      'import strawberry\nfrom apps.common.search.query_parser import parse_query\n@strawberry.type\nclass ModuleMutations:\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def create_module(self):\n        return parse_query("demo")\n',
    'backend/src/apps/common/search/query_parser.py':
      'from apps.core.search_provider import run_search\ndef parse_query(q):\n    return run_search(q)\n',
    'backend/src/apps/core/search_provider.py':
      'def run_search(query):\n    return {"hits": []}\n',
    'backend/src/apps/owasp/migrations/0073_add_pull_requests.py':
      'class Migration:\n    operations = []\n',
    'backend/tests/unit/auth_sync_test.py':
      'def test_oauth_login_sync_session():\n    pass\n',
    'frontend/src/components/RecentPullRequests.tsx':
      'export function RecentPullRequests() { return null; }\n',
    'frontend/src/wrappers/testUtil.tsx':
      'export function renderWithModule() { return null; }\n',
    'frontend/src/server/fetchCsrfToken.ts':
      'export async function fetchCsrfToken() { return fetch("/csrf/", { headers: { "X-CSRFToken": "x" } }); }\n',
    'frontend/src/server/fetchCsrfTokenServer.ts':
      'export async function fetchCsrfTokenServer() { return fetch("/csrf/"); }\n',
    'frontend/src/server/queries/apiKeyQueries.ts':
      'export const CREATE_API_KEY = gql`mutation CreateApiKey { createApiKey { ok } }`;\n',
    'frontend/src/server/mutations/moduleMutations.ts':
      'export const CREATE_MODULE = gql`mutation CreateModule { createModule { id } }`;\n',
    'frontend/src/app/api/auth/[...nextauth]/route.ts':
      'export const handler = NextAuth({});\n',
  };

  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }

  const discovery = await discoverRepositoryFiles(dir);
  const session = {
    id: 'sess-1b10b',
    name: 'demohub',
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

  return { session, dir };
}

test('Stage 1B.10B: precisionMode prevents POST/posts collisions, filters noise, and preserves executionPaths & prompt intelligence', async () => {
  const { session, dir } = await createPolyglotBugRepo();
  try {
    // 1. CSRF / POST query must NOT retrieve pull_requests or migrations
    const csrfCtx = await retrieveRepositoryContext(
      session,
      'POST requests fail with 403 CSRF verification failed',
      { precisionMode: true, excludeNoiseFiles: true, maxExcerptFiles: 8 }
    );
    const csrfFiles = csrfCtx.sourceExcerpts.map((e) => e.filePath);
    assert.ok(csrfFiles.includes('frontend/src/server/fetchCsrfToken.ts'));
    assert.ok(!csrfFiles.some((f) => f.includes('RecentPullRequests')));
    assert.ok(!csrfFiles.some((f) => f.includes('migrations/')));

    // 2. API key creation preserves CreateApiKey -> api_key.py cross-language execution path
    const capturedPrompts = [];
    const apiKeyInv = await investigateRepositoryBug(
      session,
      { description: 'API key creation mutation fails with permission error' },
      {
        geminiDeps: {
          apiKey: 'mock-key',
          model: 'gemini-3.5-flash-lite',
          generateContent: async (args) => {
            capturedPrompts.push(args.contents);
            return {
              text: JSON.stringify({
                summary: 'CreateApiKey maps to backend create_api_key.',
                potentialCauses: [],
                evidence: [
                  {
                    filePath: 'backend/src/apps/api/internal/mutations/api_key.py',
                    lineStart: 1,
                    lineEnd: 6,
                    description: 'create_api_key mutation',
                  },
                ],
                debuggingSteps: [],
                missingInformation: [],
                confidence: 'medium',
              }),
            };
          },
        },
      }
    );
    assert.ok(capturedPrompts[0].includes('executionPaths'));
    assert.ok(capturedPrompts[0].includes('crossLanguageLinks'));
    assert.ok(capturedPrompts[0].includes('architectureSignals'));
    assert.ok(capturedPrompts[0].includes('unresolvedCrossLanguageOps'));
    assert.ok(capturedPrompts[0].includes('matchingTraces'));
    assert.ok(capturedPrompts[0].includes('matchingImpacts'));
    assert.ok(capturedPrompts[0].includes('unresolvedDependencies'));
    assert.ok(
      apiKeyInv.executionPaths.some(
        (p) =>
          p.kind === 'cross_language' &&
          p.resolutionStatus === 'inferred' &&
          p.steps.some((s) => s.filePath.includes('apiKeyQueries.ts')) &&
          p.steps.some((s) => s.filePath.includes('api_key.py'))
      )
    );

    // 3. Module creation builds ordered CreateModule -> module.py -> query_parser.py path & excludes testUtil.tsx
    const modInv = await investigateRepositoryBug(
      session,
      { description: 'Creating a mentorship module fails when submitted from the frontend' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(!modInv.relatedFiles.some((f) => f.includes('testUtil.tsx')));
    assert.ok(
      modInv.executionPaths.some(
        (p) =>
          p.steps[0]?.filePath.includes('moduleMutations.ts') &&
          p.steps[1]?.filePath.includes('mutations/module.py')
      )
    );

    // 4. GitHub OAuth excludes auth_sync_test.py in precision mode
    const oauthInv = await investigateRepositoryBug(
      session,
      { description: 'GitHub OAuth login fails to sync user session' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(!oauthInv.relatedFiles.some((f) => f.includes('_test.py')));
    assert.ok(oauthInv.relatedFiles.some((f) => f.includes('nextauth')));

    // 5. Search query_parser.py reaches search_provider.py via graph IMPORTS
    const searchInv = await investigateRepositoryBug(
      session,
      { description: 'Search query parsing returns wrong results on backend' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(searchInv.relatedFiles.includes('backend/src/apps/common/search/query_parser.py'));
    assert.ok(searchInv.relatedFiles.includes('backend/src/apps/core/search_provider.py'));

    // 6. Ordinary Repository Assistant default retrieval budget remains 5 files
    const defaultCtx = await retrieveRepositoryContext(session, 'Explain backend architecture');
    assert.ok(defaultCtx.sourceExcerpts.length <= 5);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
