import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createSharedAstProject } from '../src/services/astParserService.js';
import {
  buildModuleResolutionContext,
  resolveImportTarget,
} from '../src/services/dependencyResolverService.js';
import { resolveMountedRoutes } from '../src/services/routeAnalysisService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  cleanupIngestionSession,
  completeIngestionSession,
  createIngestionSession,
  saveAnalysisToSession,
} from '../src/services/sessionStore.js';

async function createRepoFixture(name, filesMap) {
  const session = await createIngestionSession({ name, source: 'zip' });
  const discovered = [];
  const langMap = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.json': 'json',
  };

  for (const [relPath, content] of Object.entries(filesMap)) {
    const full = path.join(session.tempDir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
    const ext = path.posix.extname(relPath).toLowerCase();
    discovered.push({
      relativePath: relPath,
      extension: ext,
      language: langMap[ext] || 'other',
      size: Buffer.byteLength(content),
    });
  }

  completeIngestionSession(session.id, {
    totalFiles: discovered.length,
    supportedFiles: discovered.length,
    excludedFiles: 0,
    languages: { javascript: discovered.length },
    files: discovered,
  });

  return session;
}

test('Shared AST Project: initializes once, deduplicates repeated files, and handles malformed code', () => {
  const shared = createSharedAstProject();

  const goodA = shared.parseSource(
    'src/a.js',
    'export function greet(name) { return name; }',
    '.js'
  );
  const goodADup = shared.parseSource(
    'src/a.js',
    'export function greet(name) { return name; }',
    '.js'
  );
  const broken = shared.parseSource('src/broken.js', 'export function ( {', '.js');

  assert.equal(goodA.ok, true);
  assert.equal(goodADup, goodA);
  assert.equal(broken.ok, false);

  const stats = shared.getStats();
  assert.equal(stats.projectInits, 1);
  assert.equal(stats.parsedCount, 2);
  assert.equal(stats.duplicateSkips, 1);
});

test('Alias Resolution: supports wildcard paths, baseUrl, extends chains, cycles, missing parent, and app scoping', async () => {
  const session = await createRepoFixture('alias-monorepo', {
    'package.json': JSON.stringify({
      name: 'alias-mono',
      workspaces: ['apps/*', 'packages/*'],
    }),
    'tsconfig.base.json': JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: { '@shared/*': ['packages/shared/src/*'] },
      },
    }),
    'apps/web/tsconfig.json': JSON.stringify({
      extends: '../../tsconfig.base.json',
      compilerOptions: {
        paths: { '@/*': ['src/*'] },
      },
    }),
    'apps/api/tsconfig.json': JSON.stringify({
      extends: './missing-parent.json',
      compilerOptions: {
        paths: { '@api/*': ['src/*'] },
      },
    }),
    'apps/cycle/tsconfig.json': JSON.stringify({
      extends: './tsconfig.other.json',
    }),
    'apps/cycle/tsconfig.other.json': JSON.stringify({
      extends: './tsconfig.json',
    }),
    'apps/web/src/components/Button.tsx': 'export const Button = () => null;',
    'apps/web/src/pages/Home.tsx': "import { Button } from '@/components/Button'; import { util } from '@shared/util';",
    'apps/api/src/routes/health.js': "import { Button } from '@/components/Button';",
    'packages/shared/package.json': JSON.stringify({ name: '@mono/shared', main: 'src/index.ts' }),
    'packages/shared/src/util.ts': 'export const util = () => 1;',
    'packages/shared/src/index.ts': "export { util } from './util';",
  });

  try {
    const discoveredFileSet = new Set(session.discovery.files.map((f) => f.relativePath));
    const ctx = await buildModuleResolutionContext({
      rootDir: session.tempDir,
      discoveredFileSet,
      profile: {
        workspace: {
          isMonorepo: true,
          members: [{ name: '@mono/shared', path: 'packages/shared' }],
        },
      },
    });

    // Wildcard alias inside apps/web resolves
    const webBtn = resolveImportTarget('apps/web/src/pages/Home.tsx', '@/components/Button', discoveredFileSet, ctx);
    assert.equal(webBtn.resolutionStatus, 'resolved');
    assert.equal(webBtn.targetPath, 'apps/web/src/components/Button.tsx');
    assert.equal(webBtn.resolutionEvidence, 'tsconfig_path_alias');

    // Inherited extends alias resolves
    const webShared = resolveImportTarget('apps/web/src/pages/Home.tsx', '@shared/util', discoveredFileSet, ctx);
    assert.equal(webShared.resolutionStatus, 'resolved');
    assert.equal(webShared.targetPath, 'packages/shared/src/util.ts');
    assert.equal(webShared.resolutionEvidence, 'tsconfig_path_alias');

    // apps/web alias MUST NOT leak to apps/api!
    const apiLeak = resolveImportTarget('apps/api/src/routes/health.js', '@/components/Button', discoveredFileSet, ctx);
    assert.notEqual(apiLeak.resolutionStatus, 'resolved');

    // Explicit workspace package resolves
    const wsPkg = resolveImportTarget('apps/web/src/pages/Home.tsx', '@mono/shared', discoveredFileSet, ctx);
    assert.equal(wsPkg.resolutionStatus, 'resolved');
    assert.equal(wsPkg.targetPath, 'packages/shared/src/index.ts');
    assert.equal(wsPkg.resolutionEvidence, 'workspace_package');

    // Missing parent & cycle produced warnings without crashing
    assert.ok(ctx.warnings.some((w) => w.includes('Missing parent config')));
    assert.ok(ctx.warnings.some((w) => w.includes('Circular tsconfig/jsconfig extends')));

    // Path traversal stays blocked
    const escape = resolveImportTarget('apps/web/src/pages/Home.tsx', '../../../../../../etc/passwd', discoveredFileSet, ctx);
    assert.equal(escape.resolutionStatus, 'unresolved_out_of_bounds');
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Alias Resolution: reports ambiguity instead of picking arbitrarily', () => {
  const files = new Set(['src/a/foo.js', 'src/b/foo.js', 'src/index.js']);
  const ctx = {
    configsByDir: [
      {
        path: 'tsconfig.json',
        dir: '.',
        baseUrl: '.',
        baseDir: '.',
        paths: { '@foo/*': ['src/a/*', 'src/b/*'] },
        pathOrigins: { '@foo/*': '.' },
      },
    ],
    workspaceMembers: new Map(),
  };

  const res = resolveImportTarget('src/index.js', '@foo/foo', files, ctx);
  assert.equal(res.resolutionStatus, 'ambiguous');
  assert.equal(res.targetPath, null);
  assert.equal(res.candidates.length, 2);
});

test('Express Mounted Routes: nested mounts, multiple mounts, dynamic prefix, middleware skip, and cycle safety', async () => {
  const session = await createRepoFixture('express-mounts', {
    'src/server.js': `
import express from 'express';
import apiRouter from './routes/api.js';
import authMiddleware from './middleware/auth.js';
const app = express();
app.use('/api', apiRouter);
app.use('/v2/api', apiRouter);
app.use('/secure', authMiddleware);
`,
    'src/middleware/auth.js': `
export default function authMiddleware(req, res, next) { next(); }
`,
    'src/routes/api.js': `
import { Router } from 'express';
import userRouter from './users.js';
import dynamicRouter from './dynamic.js';
const router = Router();
router.use('/users', userRouter);
router.use(getDynamicPrefix(), dynamicRouter);
export default router;
`,
    'src/routes/users.js': `
import { Router } from 'express';
const router = Router();
router.get('/:id', getUser);
router.delete('/:id', deleteUser);
export default router;
`,
    'src/routes/dynamic.js': `
import { Router } from 'express';
const router = Router();
router.post('/items', createItem);
export default router;
`,
    'src/routes/cycleA.js': `
import { Router } from 'express';
import cycleB from './cycleB.js';
const router = Router();
router.use('/b', cycleB);
export default router;
`,
    'src/routes/cycleB.js': `
import { Router } from 'express';
import cycleA from './cycleA.js';
const router = Router();
router.use('/a', cycleA);
router.get('/ping', ping);
export default router;
`,
  });

  try {
    const analyzed = await analyzeRepositorySession(session);
    saveAnalysisToSession(session.id, analyzed);

    const routeLabels = analyzed.graph.nodes
      .filter((n) => n.type === 'api_route')
      .map((n) => ({
        label: n.label,
        path: n.metadata.path,
        localPath: n.metadata.localPath,
        status: n.metadata.resolutionStatus,
        prefix: n.metadata.mountPrefix,
      }));

    // Nested + multiple mounts resolved cleanly
    assert.ok(routeLabels.some((r) => r.label === 'GET /api/users/:id' && r.localPath === '/:id' && r.status === 'resolved'));
    assert.ok(routeLabels.some((r) => r.label === 'DELETE /api/users/:id' && r.localPath === '/:id' && r.status === 'resolved'));
    assert.ok(routeLabels.some((r) => r.label === 'GET /v2/api/users/:id' && r.status === 'resolved'));

    // Dynamic mount prefix classified as partial (never invented!)
    const dynRoute = routeLabels.find((r) => r.localPath === '/items');
    assert.ok(dynRoute);
    assert.equal(dynRoute.status, 'partial');
    assert.equal(dynRoute.prefix, '<dynamic>');

    // Arbitrary middleware file did NOT gain bogus route entries
    assert.equal(analyzed.graph.nodes.some((n) => n.relativePath === 'src/middleware/auth.js' && n.type === 'api_route'), false);

    // Cycle terminated cleanly and preserved HANDLES_ROUTE edge
    assert.ok(analyzed.graph.edges.some((e) => e.type === 'HANDLES_ROUTE'));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
