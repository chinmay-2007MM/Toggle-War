import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  parsePythonSourceContent,
  resolvePythonImportTarget,
} from '../src/services/pythonParserService.js';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { buildRepositoryProfile } from '../src/services/repositoryProfileService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';
import { askRepositoryAssistant } from '../src/services/repositoryChatService.js';

async function createTempRepo(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b6-'));
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

test('Stage 1B.6: Python parser extracts imports, classes, functions, Django apps/urls/views, and Strawberry types', () => {
  const source = `
from django.urls import include, path
from .views import (
    ProjectListView,
    health_check,
)
import strawberry

class ProjectsConfig(AppConfig):
    name = "apps.owasp"

@strawberry.type
class ProjectNode:
    name: str

class ProjectListView(APIView):
    def get(self, request):
        return None

@api_view(["GET"])
def health_check(request):
    return {"ok": True}

urlpatterns = [
    path("api/v1/", include("apps.owasp.urls")),
    path("health/", health_check),
]
`;
  const parsed = parsePythonSourceContent('backend/apps/owasp/urls.py', source);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.language, 'python');
  assert.ok(parsed.imports.some((i) => i.source === 'django.urls'));
  assert.ok(
    parsed.imports.some(
      (i) =>
        i.source === '.views' &&
        i.namedImports.includes('ProjectListView') &&
        i.namedImports.includes('health_check')
    )
  );
  assert.ok(parsed.djangoApps.some((a) => a.appName === 'apps.owasp'));
  assert.ok(parsed.graphqlTypes.some((g) => g.name === 'ProjectNode'));
  assert.ok(parsed.djangoViews.some((v) => v.name === 'ProjectListView' && v.kind === 'class'));
  assert.ok(parsed.djangoViews.some((v) => v.name === 'health_check' && v.kind === 'function'));
  assert.ok(parsed.djangoUrls.some((u) => u.includeTarget === 'apps.owasp.urls'));
  assert.ok(parsed.djangoUrls.some((u) => u.path === '/health/' && u.handlerName === 'health_check'));
});

test('Stage 1B.6: resolvePythonImportTarget resolves relative and backend-prefixed absolute imports', () => {
  const discovered = new Set([
    'backend/apps/owasp/views.py',
    'backend/apps/owasp/__init__.py',
    'backend/apps/core/utils.py',
  ]);

  const rel = resolvePythonImportTarget('backend/apps/owasp/urls.py', '.views', discovered);
  assert.equal(rel.resolutionStatus, 'resolved');
  assert.equal(rel.targetPath, 'backend/apps/owasp/views.py');

  const abs = resolvePythonImportTarget('backend/apps/owasp/views.py', 'apps.core.utils', discovered);
  assert.equal(abs.resolutionStatus, 'resolved');
  assert.equal(abs.targetPath, 'backend/apps/core/utils.py');

  const ext = resolvePythonImportTarget('backend/apps/owasp/views.py', 'django.http', discovered);
  assert.equal(ext.resolutionStatus, 'external');
  assert.equal(ext.targetPath, null);
});

test('Stage 1B.6: discovery supports Python/TOML/YAML and reports categorized exclusion breakdown', async () => {
  const dir = await createTempRepo({
    'backend/manage.py': 'def main():\n    pass\n',
    'backend/pyproject.toml': '[project]\nname = "demo-polyglot"\ndependencies = ["django>=5.0"]\n',
    'docker-compose.yml': 'services: {}\n',
    'frontend/src/App.tsx': 'export function App() { return <div>Hi</div>; }\n',
    'notes/data.csv': 'a,b,c\n1,2,3\n',
    'assets/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });

  try {
    const discovery = await discoverRepositoryFiles(dir);
    assert.ok(discovery.languages.python >= 1);
    assert.ok(discovery.languages.toml >= 1);
    assert.ok(discovery.languages.yaml >= 1);
    assert.ok(discovery.languages.typescript >= 1);
    assert.ok(discovery.excludedBreakdown.unsupportedLanguage >= 1);
    assert.ok(discovery.excludedBreakdown.binaryOrMedia >= 1);
    assert.ok(discovery.unsupportedExtensions.some((e) => e.extension === '.csv'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.6: analyzeRepositorySession supports incremental progress, cancellation, and pyproject profiling', async () => {
  const dir = await createTempRepo({
    'README.md': '# Demo Polyglot\n\nConnects security contributors with open-source projects.\n',
    'backend/manage.py': 'def main():\n    pass\n',
    'backend/pyproject.toml':
      '[project]\nname = "demo-polyglot"\nversion = "1.0.0"\ndescription = "Community platform"\ndependencies = ["django>=5.0", "strawberry-graphql"]\n',
    'backend/config/urls.py':
      'from django.urls import include, path\nurlpatterns = [path("api/", include("apps.core.urls"))]\n',
    'backend/apps/core/urls.py':
      'from django.urls import path\nfrom .views import ping\nurlpatterns = [path("ping/", ping)]\n',
    'backend/apps/core/views.py':
      'from django.http import JsonResponse\ndef ping(request):\n    return JsonResponse({"ok": True})\n',
    'frontend/package.json': JSON.stringify({
      name: 'demo-web',
      dependencies: { next: '15.0.0', react: '19.0.0' },
    }),
    'frontend/src/index.ts': 'export const app = "demo";\n',
  });

  try {
    const discovery = await discoverRepositoryFiles(dir);
    const session = {
      id: 'session-1b6',
      name: 'demo-polyglot',
      source: 'github',
      tempDir: dir,
      discovery,
    };

    const progressEvents = [];
    const result = await analyzeRepositorySession(session, {
      onProgress: (p) => progressEvents.push(p),
    });

    assert.ok(progressEvents.length > 0);
    assert.equal(result.summary.status, 'completed');
    assert.ok(result.summary.pythonAnalyzedFiles >= 3);
    assert.ok(result.summary.jsTsAnalyzedFiles >= 1);
    assert.ok(result.profile.frameworks.some((f) => f.name === 'Django'));
    assert.ok(result.profile.frameworks.some((f) => f.name === 'Next.js'));
    assert.ok(result.profile.entryPoints.some((e) => e.path === 'backend/manage.py'));

    // Verify cancellation throws AbortError without corrupting prior state
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () => analyzeRepositorySession(session, { signal: controller.signal }),
      (err) => err.name === 'AbortError' || err.code === 'ANALYSIS_CANCELLED'
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.6: general repository questions retrieve profile evidence and fall back deterministically when Gemini fails', async () => {
  const dir = await createTempRepo({
    'README.md': '# OWASP Demo\n\nHelps contributors discover OWASP projects and chapters.\n',
    'backend/pyproject.toml':
      '[project]\nname = "owasp-demo"\ndescription = "Project discovery platform"\ndependencies = ["django>=5.0"]\n',
    'backend/manage.py': 'def main():\n    pass\n',
  });

  try {
    const discovery = await discoverRepositoryFiles(dir);
    const session = {
      id: 'session-chat-1b6',
      name: 'owasp-demo',
      source: 'github',
      tempDir: dir,
      discovery,
    };
    session.profile = await buildRepositoryProfile(session);
    session.analysis = {
      analyzedFiles: 1,
      totalFunctions: 1,
      totalClasses: 0,
      totalComponents: 0,
      totalRoutes: 0,
      totalDependencies: 0,
      profile: session.profile,
    };
    session.graph = { nodes: [], edges: [] };

    const context = await retrieveRepositoryContext(session, 'Explain what this project is about');
    assert.ok(context.repository.profile.readmeSummary);
    assert.ok(context.sourceExcerpts.some((e) => e.filePath === 'README.md'));

    const reply = await askRepositoryAssistant(session, 'Explain what this project is about', {
      geminiDeps: {
        envConfig: { gemini: { isConfigured: false, apiKey: null, model: 'gemini-3.5-flash-lite' } },
      },
    });
    assert.equal(reply.fallbackUsed, true);
    assert.equal(reply.aiAvailable, false);
    assert.ok(reply.providerDiagnostic);
    assert.match(reply.answer, /owasp-demo|contributors|Django/i);
    assert.ok(reply.evidence.some((e) => e.filePath === 'README.md'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.6 Audit: file accounting excludes directories from regular file total, primaryLanguage picks dominant code language, and Django URLs parse cleanly', async () => {
  const parsed = parsePythonSourceContent(
    'backend/src/settings/urls.py',
    `urlpatterns = [
    path("idx/", csrf_protect(algolia_search)),
    path("owasp/", include(owasp_urls)),
]
`
  );
  assert.equal(parsed.djangoUrls[0].handlerName, 'csrf_protect(algolia_search)');
  assert.equal(parsed.djangoUrls[1].includeTarget, 'owasp_urls');
  assert.equal(parsed.djangoUrls[1].handlerName, null);

  const dir = await createTempRepo({
    'node_modules/pkg/index.js': 'module.exports = 1;\n',
    'backend/a.py': 'def a(): pass\n',
    'backend/b.py': 'def b(): pass\n',
    'backend/c.py': 'def c(): pass\n',
    'frontend/app.ts': 'export const x = 1;\n',
    'backend/notes.csv': 'a,b\n1,2\n',
  });
  try {
    const discovery = await discoverRepositoryFiles(dir);
    assert.equal(discovery.totalFiles, discovery.supportedFiles + discovery.excludedFiles);
    assert.equal(discovery.excludedDirectories, 1);
    assert.equal(discovery.excludedBreakdown.excludedDirectory, 1);

    const profile = await buildRepositoryProfile({
      id: 'audit-lang',
      name: 'poly',
      source: 'github',
      tempDir: dir,
      discovery,
    });
    assert.equal(profile.primaryLanguage, 'python');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
