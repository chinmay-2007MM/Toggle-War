import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';
import { investigateRepositoryBug } from '../src/services/codeInvestigationService.js';
import {
  cleanupIngestionSession,
  completeIngestionSession,
  createIngestionSession,
  saveAnalysisToSession,
} from '../src/services/sessionStore.js';

function computePrecisionRecall(retrieved, expected) {
  const retSet = new Set(retrieved);
  const expSet = new Set(expected);
  let tp = 0;
  for (const item of retSet) {
    if (expSet.has(item)) tp += 1;
  }
  const precision = retSet.size > 0 ? tp / retSet.size : 0;
  const recall = expSet.size > 0 ? tp / expSet.size : 0;
  return { tp, precision, recall };
}

async function buildFixture(name, filesMap) {
  const session = await createIngestionSession({ name, source: 'zip' });
  const discovered = [];
  const langMap = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.json': 'json',
    '.yaml': 'other',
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

  const languages = {};
  for (const f of discovered) {
    languages[f.language] = (languages[f.language] || 0) + 1;
  }

  completeIngestionSession(session.id, {
    totalFiles: discovered.length,
    supportedFiles: discovered.length,
    excludedFiles: 0,
    languages,
    files: discovered,
  });

  const t0 = performance.now();
  const analyzed = await analyzeRepositorySession(session);
  const durationMs = performance.now() - t0;
  saveAnalysisToSession(session.id, analyzed);
  return { session, analyzed, durationMs };
}

test('Stage 1B.5 Benchmark A: TypeScript/React app with path aliases', async () => {
  const { session, analyzed } = await buildFixture('bench-ts-react', {
    'package.json': JSON.stringify({
      name: 'ts-react-app',
      dependencies: { react: '^19.0.0' },
      devDependencies: { typescript: '^5.6.0', vite: '^6.0.0' },
    }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] }, jsx: 'react-jsx' },
    }),
    'src/components/Button.tsx': 'export const Button = ({ label }) => <button>{label}</button>;\n',
    'src/api/client.ts': "export async function fetchItems() { return fetch('/api/items'); }\n",
    'src/pages/ItemsPage.tsx': "import { Button } from '@/components/Button';\nimport { fetchItems } from '@/api/client';\nexport function ItemsPage() { fetchItems(); return <Button label='Load' />; }\n",
    'src/utils/unrelated.ts': 'export const PI = 3.14;\n',
  });

  try {
    const imports = analyzed.graph.edges
      .filter((e) => e.type === 'IMPORTS')
      .map((e) => `${e.source}->${e.target}`);
    const expectedImports = [
      'file:src/pages/ItemsPage.tsx->file:src/components/Button.tsx',
      'file:src/pages/ItemsPage.tsx->file:src/api/client.ts',
    ];
    const metrics = computePrecisionRecall(imports, expectedImports);
    assert.equal(metrics.recall, 1);
    assert.equal(metrics.precision, 1);
    assert.equal(analyzed.profile.primaryLanguage, 'typescript');
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Stage 1B.5 Benchmark B: Express multi-mount backend endpoint-only investigation reaches controller & service', async () => {
  const { session, analyzed } = await buildFixture('bench-express-mounts', {
    'package.json': JSON.stringify({
      name: 'express-api',
      dependencies: { express: '^4.21.0' },
    }),
    'src/services/orderService.js': 'export async function findOrder(id) { return Order.findById(id); }\n',
    'src/controllers/orderController.js': "import { findOrder } from '../services/orderService.js';\nexport async function getOrder(req, res) { const o = await findOrder(req.params.id); res.json(o); }\n",
    'src/routes/orders.js': "import { Router } from 'express';\nimport { getOrder } from '../controllers/orderController.js';\nconst router = Router();\nrouter.get('/:id', getOrder);\nexport default router;\n",
    'src/routes/api.js': "import { Router } from 'express';\nimport ordersRouter from './orders.js';\nconst router = Router();\nrouter.use('/orders', ordersRouter);\nexport default router;\n",
    'src/server.js': "import express from 'express';\nimport apiRouter from './routes/api.js';\nconst app = express();\napp.use('/api/v1', apiRouter);\n",
    'src/utils/noise.js': 'export const noop = () => {};\n',
  });

  try {
    const routes = analyzed.graph.nodes
      .filter((n) => n.type === 'api_route')
      .map((n) => n.label);
    assert.ok(routes.includes('GET /api/v1/orders/:id'));

    // Endpoint-only investigation MUST traverse route -> controller -> service
    const inv = await investigateRepositoryBug(
      session,
      { method: 'GET', endpoint: '/api/v1/orders/:id' },
      { geminiDeps: { apiKey: '', model: 'gemini-3.5-flash-lite' } }
    );
    assert.equal(inv.relevantRoute?.label, 'GET /api/v1/orders/:id');

    const expectedFiles = [
      'src/routes/orders.js',
      'src/controllers/orderController.js',
      'src/services/orderService.js',
    ];
    const metrics = computePrecisionRecall(inv.relatedFiles, expectedFiles);
    assert.equal(metrics.recall, 1);
    assert.equal(inv.relatedFiles.includes('src/utils/noise.js'), false);

    // Check selection reasons record downstream route traversal
    const ctx = await retrieveRepositoryContext(session, 'GET /api/v1/orders/:id', {
      method: 'GET',
      endpoint: '/api/v1/orders/:id',
    });
    const svcExcerpt = ctx.sourceExcerpts.find((e) => e.filePath === 'src/services/orderService.js');
    assert.ok(svcExcerpt);
    assert.ok(svcExcerpt.selectionReasons.some((r) => r.startsWith('route_downstream:')));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Stage 1B.5 Benchmark C: larger 40-file multi-package TS monorepo completes with bounded retrieval', async () => {
  const files = {
    'package.json': JSON.stringify({ name: 'bench-mono', workspaces: ['apps/*', 'packages/*'] }),
    'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"\n',
    'tsconfig.base.json': JSON.stringify({
      compilerOptions: { baseUrl: '.', paths: { '@shared/*': ['packages/shared/src/*'] } },
    }),
    'apps/api/tsconfig.json': JSON.stringify({ extends: '../../tsconfig.base.json' }),
    'packages/shared/package.json': JSON.stringify({ name: '@mono/shared', main: 'src/index.ts' }),
    'packages/shared/src/index.ts': 'export const sharedVersion = "1.0";\n',
  };

  for (let i = 0; i < 36; i += 1) {
    files[`apps/api/src/mod${i}.ts`] = `import { sharedVersion } from '@shared/index';\nexport function fn${i}() { return sharedVersion + '${i}'; }\n`;
  }

  const { session, analyzed, durationMs } = await buildFixture('bench-ts-monorepo', files);
  try {
    assert.equal(analyzed.profile.workspace.isMonorepo, true);
    assert.equal(analyzed.profile.workspace.type, 'pnpm');
    assert.ok(analyzed.summary.analyzedFiles >= 37);
    assert.ok(durationMs < 15000, `Analysis took too long: ${durationMs}ms`);

    const ctx = await retrieveRepositoryContext(session, 'fn12 sharedVersion');
    assert.ok(ctx.sourceExcerpts.length <= 5);
    assert.ok(ctx.matchedNodes.length <= 28);
    assert.ok(ctx.matchedEdges.length <= 36);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
