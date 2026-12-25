import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { classifyQuestion, QUESTION_CATEGORIES } from '../src/services/questionClassifier.js';
import {
  buildCrossLanguageLinks,
  extractFileArchitectureSignals,
} from '../src/services/architectureAdapters.js';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';

async function createTempRepo(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b7-'));
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

test('Stage 1B.7: question classifier maps architectural questions deterministically', () => {
  assert.equal(classifyQuestion('Where are Django applications registered?').primaryCategory, QUESTION_CATEGORIES.APP_REGISTRATION);
  assert.equal(classifyQuestion('Where is the GraphQL schema defined?').primaryCategory, QUESTION_CATEGORIES.GRAPHQL);
  assert.equal(classifyQuestion('How does the frontend communicate with the backend?').primaryCategory, QUESTION_CATEGORIES.FRONTEND_BACKEND_FLOW);
  assert.equal(classifyQuestion('How are API routes configured and connected to handlers?').primaryCategory, QUESTION_CATEGORIES.API_ROUTING);
  assert.equal(classifyQuestion('How does authentication work?').primaryCategory, QUESTION_CATEGORIES.AUTHENTICATION);
  assert.equal(classifyQuestion('Explain the database and model architecture.').primaryCategory, QUESTION_CATEGORIES.DATABASE_MODELS);
  assert.equal(classifyQuestion('Explain the complete backend architecture.').primaryCategory, QUESTION_CATEGORIES.BACKEND_ARCHITECTURE);
  assert.equal(classifyQuestion('What is this project about?').primaryCategory, QUESTION_CATEGORIES.REPOSITORY_OVERVIEW);
  assert.equal(classifyQuestion('Fix crash in login stack trace').isTestQuery, false);
});

test('Stage 1B.7: adapters extract Django, DRF, Ninja, Strawberry, and Apollo signals generically', () => {
  const djangoSignals = extractFileArchitectureSignals(
    { relativePath: 'custom_srv/conf.py', extension: '.py' },
    `
INSTALLED_APPS = ["django.contrib.admin", "myorg.billing"]
ROOT_URLCONF = "custom_srv.routes"
AUTH_USER_MODEL = "billing.Account"
DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql"}}
router.register("invoices", InvoiceViewSet)
@router.get("/health")
def health(request):
    return {"ok": True}
`,
    { classes: [{ name: 'Account', bases: ['AbstractUser'], startLine: 10 }], djangoApps: [], djangoUrls: [] }
  );

  const roles = new Set(djangoSignals.map((s) => s.role));
  assert.ok(roles.has('app_registration'));
  assert.ok(roles.has('api_routing'));
  assert.ok(roles.has('authentication'));
  assert.ok(roles.has('database_config'));
  assert.ok(roles.has('database_model'));
  assert.ok(djangoSignals.some((s) => s.metadata?.framework === 'drf'));
  assert.ok(djangoSignals.some((s) => s.metadata?.framework === 'django-ninja'));

  const gqlBackend = extractFileArchitectureSignals(
    { relativePath: 'custom_srv/gql.py', extension: '.py' },
    `
import strawberry
@strawberry.type
class Query:
    @strawberry.field
    def list_widgets(self):
        return []
schema = strawberry.Schema(query=Query, mutation=Mutation)
`,
    {}
  );
  assert.ok(gqlBackend.some((s) => s.role === 'graphql_schema'));
  assert.ok(gqlBackend.some((s) => s.role === 'graphql_resolver' && s.metadata.fieldName === 'list_widgets'));

  const gqlFrontend = extractFileArchitectureSignals(
    { relativePath: 'web/ops.ts', extension: '.ts' },
    `
const client = new ApolloClient({ uri: process.env.NEXT_PUBLIC_GQL_URL });
export const GET_WIDGETS = gql\`
  query GetWidgets {
    listWidgets {
      id
    }
  }
\`;
`,
    {}
  );
  const linked = buildCrossLanguageLinks([...gqlBackend, ...gqlFrontend]);
  assert.equal(linked.links.length, 1);
  assert.equal(linked.links[0].provenance, 'graphql_root_field_match');
  assert.equal(linked.links[0].targetField, 'list_widgets');
  assert.ok(linked.links[0].missingLinks.some((m) => /dynamic/i.test(m)));
});

test('Stage 1B.7: cross-language linker reports missing/ambiguous ops instead of inventing edges', () => {
  const signals = [
    {
      adapter: 'graphql',
      role: 'graphql_operation',
      relativePath: 'web/a.ts',
      line: 5,
      metadata: { operationType: 'query', operationName: 'GetMissing', rootField: 'missingField', normalizedRootField: 'missingfield' },
    },
    {
      adapter: 'graphql',
      role: 'graphql_operation',
      relativePath: 'web/b.ts',
      line: 9,
      metadata: { operationType: 'query', operationName: 'GetDup', rootField: 'dupField', normalizedRootField: 'dupfield' },
    },
    {
      adapter: 'graphql',
      role: 'graphql_resolver',
      relativePath: 'srv/r1.py',
      line: 3,
      metadata: { operationType: 'query', fieldName: 'dup_field', normalizedName: 'dupfield' },
    },
    {
      adapter: 'graphql',
      role: 'graphql_resolver',
      relativePath: 'srv/r2.py',
      line: 7,
      metadata: { operationType: 'query', fieldName: 'dup_field', normalizedName: 'dupfield' },
    },
  ];
  const res = buildCrossLanguageLinks(signals);
  assert.equal(res.links.length, 0);
  assert.equal(res.unresolvedOperations.length, 2);
  assert.ok(res.unresolvedOperations.some((u) => /Ambiguous/i.test(u.reason)));
  assert.ok(res.unresolvedOperations.some((u) => /No matching/i.test(u.reason)));
});

test('Stage 1B.7: multi-repo retrieval works on arbitrary layout without hardcoded filenames and deprioritizes tests', async () => {
  const dir = await createTempRepo({
    'srv/arbitrary_cfg.py': `
INSTALLED_APPS = ["billing", "accounts"]
ROOT_URLCONF = "srv.router"
DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql"}}
`,
    'srv/arbitrary_gql.py': `
import strawberry
@strawberry.type
class Query:
    @strawberry.field
    def invoice_summary(self):
        return None
schema = strawberry.Schema(query=Query)
`,
    'srv/tests/fuzz_graphql.py': 'def test_graphql_schema():\n    # graphql schema installed apps\n    pass\n',
    'web/data/client.ts': `
export const client = new ApolloClient({ uri: "https://api.example.com/graphql" });
export const GET_INVOICE = gql\`query GetInvoice { invoiceSummary { id } }\`;
`,
  });

  try {
    const discovery = await discoverRepositoryFiles(dir);
    const session = { id: 's-1b7', name: 'custom-poly', source: 'github', tempDir: dir, discovery };
    const result = await analyzeRepositorySession(session);
    Object.assign(session, {
      graph: result.graph,
      analysis: result.summary,
      profile: result.profile,
      parsedFiles: result.parsedFiles,
      architectureSignals: result.architectureSignals,
      crossLanguageLinks: result.crossLanguageLinks,
    });

    assert.equal(result.summary.crossLanguageEdgesCount, 1);
    assert.ok(result.graph.edges.some((e) => e.type === 'CROSS_LANGUAGE_CALLS'));

    const appsCtx = await retrieveRepositoryContext(session, 'Where are Django applications registered?');
    assert.equal(appsCtx.sourceExcerpts[0]?.filePath, 'srv/arbitrary_cfg.py');

    const gqlCtx = await retrieveRepositoryContext(session, 'Where is the GraphQL schema defined?');
    assert.equal(gqlCtx.sourceExcerpts[0]?.filePath, 'srv/arbitrary_gql.py');
    const fuzzIdx = gqlCtx.sourceExcerpts.findIndex((e) => e.filePath.includes('tests/fuzz'));
    assert.ok(fuzzIdx === -1 || fuzzIdx > 0, 'Test/fuzz file must not outrank implementation');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
