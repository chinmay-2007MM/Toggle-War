import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  classifySecurityConcept,
  investigateRepositoryBug,
} from '../src/services/codeInvestigationService.js';

async function analyzeFixture(files, id = 'sess-1b111') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b111-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  const discovery = await discoverRepositoryFiles(dir);
  const session = {
    id,
    name: 'precision-fixture',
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

const IMPORT_PADDING = Array.from({ length: 50 }, (_, i) => `import mod_${i}`).join('\n');

const FIXTURE = {
  'backend/pyproject.toml':
    '[project]\nname = "app"\ndependencies = ["django", "strawberry-graphql"]\n',
  'backend/src/apps/nest/api/internal/mutations/user.py':
    'import strawberry\n@strawberry.type\nclass UserMutations:\n    @strawberry.mutation\n    def github_auth(self):\n        return None\n',
  'backend/src/apps/api/models/api_key.py':
    'MAX_ACTIVE_KEYS = 5\nclass ApiKey:\n    pass\n',
  'backend/src/apps/api/internal/mutations/api_key.py':
    'import strawberry\nfrom apps.api.models.api_key import MAX_ACTIVE_KEYS\n@strawberry.type\nclass ApiKeyMutations:\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def create_api_key(self):\n        return MAX_ACTIVE_KEYS\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def revoke_api_key(self):\n        return None\n',
  'backend/src/apps/mentorship/api/internal/mutations/module.py':
    `${IMPORT_PADDING}\nimport strawberry\n@strawberry.type\nclass ModuleMutations:\n    @strawberry.mutation\n    def create_module(self):\n        return None\n    @strawberry.mutation\n    def update_module(self):\n        return None\n    @strawberry.mutation\n    def delete_module(self):\n        return None\n`,
  'backend/src/apps/mentorship/api/internal/queries/module.py':
    'import strawberry\n@strawberry.type\nclass ModuleQueries:\n    @strawberry.field\n    def get_module(self):\n        return None\n    @strawberry.field\n    def get_module_issues(self):\n        return None\n',
  'backend/src/apps/mentorship/api/internal/queries/mentorship.py':
    'import strawberry\n@strawberry.type\nclass MentorshipQueries:\n    @strawberry.field\n    def get_mentee_details(self):\n        return None\n',
  'frontend/src/server/queries/authQueries.ts':
    'export const SYNC = gql`mutation SyncDjangoSession { githubAuth { ok } }`;\n',
  'frontend/src/server/queries/apiKeyQueries.ts':
    'export const CREATE_KEY = gql`mutation CreateApiKey { createApiKey { id } }`;\nexport const REVOKE_KEY = gql`mutation RevokeApiKey { revokeApiKey { id } }`;\n',
  'frontend/src/server/mutations/moduleMutations.ts':
    'export const CREATE_MODULE = gql`mutation CreateModule { createModule { id } }`;\nexport const UPDATE_MODULE = gql`mutation UpdateModule { updateModule { id } }`;\nexport const DELETE_MODULE = gql`mutation DeleteModule { deleteModule { id } }`;\n',
  'frontend/src/server/queries/moduleQueries.ts':
    'export const GET_MODULE = gql`query GetModuleByID { getModule { id } }`;\nexport const GET_MODULE_ISSUES = gql`query GetModuleIssues { getModuleIssues { id } }`;\nexport const GET_MENTEE = gql`query GetModuleMenteeDetails { getMenteeDetails { id } }`;\n',
};

test('Stage 1B.11.1 (1-7): excludes unrelated GraphQL operations while preserving exact action+entity links and inclusionReason', async () => {
  const { dir, session } = await analyzeFixture(FIXTURE, 'sess-1b111-ops');
  try {
    // 1 & 7: OAuth keeps SyncDjangoSession -> github_auth and excludes GetModuleIssues
    const oauth = await investigateRepositoryBug(
      session,
      { description: 'GitHub OAuth login fails or does not sync user session with backend' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    const oauthOps = oauth.executionPaths.flatMap((p) => p.steps.map((s) => s.symbol || ''));
    assert.ok(oauthOps.some((s) => s.includes('SyncDjangoSession')));
    assert.ok(oauthOps.some((s) => s.includes('github_auth')));
    assert.ok(!oauthOps.some((s) => s.includes('GetModuleIssues')));
    assert.ok(oauth.executionPaths.every((p) => Boolean(p.inclusionReason)));

    // 2 & 6: API-key creation keeps CreateApiKey -> create_api_key and excludes RevokeApiKey
    const apiKey = await investigateRepositoryBug(
      session,
      { description: 'API key creation mutation fails authorization check' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    const keyOps = apiKey.executionPaths.flatMap((p) => p.steps.map((s) => s.symbol || ''));
    assert.ok(keyOps.some((s) => s.includes('CreateApiKey')));
    assert.ok(keyOps.some((s) => s.includes('create_api_key')));
    assert.ok(!keyOps.some((s) => s.includes('RevokeApiKey')));

    // 3, 4 & 5: Module creation keeps CreateModule -> create_module and excludes Delete/Update/Queries
    const mod = await investigateRepositoryBug(
      session,
      { description: 'Creating a new module fails in the mutation flow' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    const modOps = mod.executionPaths.flatMap((p) => p.steps.map((s) => s.symbol || ''));
    assert.ok(modOps.some((s) => s.includes('CreateModule')));
    assert.ok(modOps.some((s) => s.includes('create_module')));
    assert.ok(!modOps.some((s) => s.includes('DeleteModule')));
    assert.ok(!modOps.some((s) => s.includes('UpdateModule')));
    assert.ok(!modOps.some((s) => s.includes('GetModuleByID')));
    assert.ok(!modOps.some((s) => s.includes('GetModuleIssues')));
    assert.ok(!modOps.some((s) => s.includes('GetModuleMenteeDetails')));

    // Problem 2 check: focused excerpt for module.py targets create_module (~line 55), not line 1 imports
    const modEv = mod.diagnosticEvidence.find((e) =>
      e.filePath.endsWith('mutations/module.py')
    );
    assert.ok(modEv, 'Expected diagnosticEvidence for mutations/module.py');
    assert.ok(
      modEv.lineStart > 30,
      `Expected module.py excerpt to focus near create_module (>30), got lineStart=${modEv.lineStart}`
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.11.1 (8-11): security concept classification and missing runtime evidence safeguard', async () => {
  // 9: MAX_ACTIVE_KEYS is resource_limit, NOT authorization
  assert.equal(
    classifySecurityConcept('MAX_ACTIVE_KEYS limits each user to 5 active API keys'),
    'resource_limit'
  );
  // 10: IsAuthenticated is authentication
  assert.equal(
    classifySecurityConcept('Mutation is protected by IsAuthenticated permission class'),
    'authentication'
  );
  // Role/ownership is authorization
  assert.equal(
    classifySecurityConcept('RBAC role-based permission policy checks ownership'),
    'authorization'
  );

  // 8 & 11: Contextual manifest / missing runtime evidence does not yield HIGH diagnosis confidence
  const { dir, session } = await analyzeFixture(FIXTURE, 'sess-1b111-sec');
  try {
    const inv = await investigateRepositoryBug(
      session,
      { description: 'API key creation mutation fails authorization check' },
      {
        geminiDeps: {
          apiKey: 'fake-key-for-mock',
          model: 'gemini-3.5-flash-lite',
          generateContent: async () => ({
            text: JSON.stringify({
              summary: 'Observed IsAuthenticated and MAX_ACTIVE_KEYS without runtime logs.',
              potentialCauses: [
                {
                  title: 'IsAuthenticated check',
                  kind: 'fact',
                  confidence: 'medium',
                  explanation: 'create_api_key requires IsAuthenticated.',
                  filePath: 'backend/src/apps/api/internal/mutations/api_key.py',
                  lineStart: 5,
                  lineEnd: 6,
                },
                {
                  title: 'MAX_ACTIVE_KEYS cap',
                  kind: 'hypothesis',
                  confidence: 'low',
                  explanation: 'MAX_ACTIVE_KEYS restricts key count to 5.',
                  filePath: 'backend/src/apps/api/models/api_key.py',
                  lineStart: 1,
                  lineEnd: 1,
                },
              ],
              evidence: [
                {
                  filePath: 'backend/src/apps/api/internal/mutations/api_key.py',
                  lineStart: 5,
                  lineEnd: 6,
                  description: 'IsAuthenticated decorator on create_api_key.',
                },
                {
                  filePath: 'backend/pyproject.toml',
                  lineStart: 1,
                  lineEnd: 3,
                  description: 'Manifest file.',
                },
              ],
              debuggingSteps: ['Capture failing HTTP status code'],
              missingInformation: ['Runtime auth token and user record'],
              confidence: 'high',
            }),
          }),
        },
      }
    );

    assert.equal(inv.potentialCauses[0].securityCategory, 'authentication');
    assert.equal(inv.potentialCauses[1].securityCategory, 'resource_limit');
    assert.notEqual(inv.confidence, 'high');
    assert.ok(!inv.relatedFiles.includes('backend/pyproject.toml'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.11.1 (12): Python traceback matching remains intact without cross-language links', async () => {
  const { dir, session } = await analyzeFixture(
    {
      'src/parser.py': 'def parse(x):\n    raise ValueError(x)\n',
    },
    'sess-1b111-pytb'
  );
  try {
    const inv = await investigateRepositoryBug(
      session,
      {
        description: 'Parser raises ValueError',
        stackTrace:
          'Traceback (most recent call last):\n  File "src/parser.py", line 2, in parse\nValueError: bad',
      },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.equal(inv.stackFramesMatched.length, 1);
    assert.equal(inv.stackFramesMatched[0].matchedPath, 'src/parser.py');
    assert.equal(inv.executionPaths.length, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
