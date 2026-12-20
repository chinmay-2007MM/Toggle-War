import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRepositoryProfile, parseJsonc } from '../src/services/repositoryProfileService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  cleanupIngestionSession,
  completeIngestionSession,
  createIngestionSession,
  saveAnalysisToSession,
} from '../src/services/sessionStore.js';

async function writeFiles(rootDir, filesMap) {
  const discovered = [];
  for (const [relPath, content] of Object.entries(filesMap)) {
    const full = path.join(rootDir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
    if (!relPath.includes('node_modules/')) {
      const ext = path.posix.extname(relPath).toLowerCase();
      const langMap = { '.js': 'javascript', '.jsx': 'javascript', '.ts': 'typescript', '.json': 'json', '.md': 'markdown' };
      discovered.push({
        relativePath: relPath,
        extension: ext,
        language: langMap[ext] || 'other',
        size: Buffer.byteLength(content),
      });
    }
  }
  const languages = {};
  for (const f of discovered) {
    languages[f.language] = (languages[f.language] || 0) + 1;
  }
  return {
    totalFiles: discovered.length,
    supportedFiles: discovered.length,
    excludedFiles: 0,
    languages,
    files: discovered,
  };
}

test('Repository Profile: conventional single-package Express + React app with README and jsconfig', async () => {
  const session = await createIngestionSession({ name: 'single-app', source: 'zip' });
  try {
    const discovery = await writeFiles(session.tempDir, {
      'package.json': JSON.stringify({
        name: 'my-awesome-app',
        version: '1.2.3',
        description: 'Sample web application',
        main: 'src/server.js',
        packageManager: 'npm@10.8.0',
        scripts: {
          start: 'node src/server.js',
          dev: 'vite',
          test: 'vitest',
        },
        dependencies: {
          express: '^4.21.0',
          react: '^19.0.0',
          axios: '^1.7.0',
        },
        devDependencies: {
          vite: '^6.0.0',
          vitest: '^2.0.0',
          typescript: '^5.6.0',
        },
      }),
      'README.md': '# My Awesome App\n\nA fast full-stack demo.\n\n## Installation\nRun npm install.\n',
      'jsconfig.json': `{
        // Comment allowed
        "compilerOptions": {
          "baseUrl": ".",
          "paths": { "@/*": ["src/*"], },
          "jsx": "react-jsx",
        }
      }`,
      'src/server.js': "import express from 'express'; const app = express(); app.get('/api/health', () => {});",
      'node_modules/ignored-pkg/package.json': JSON.stringify({ name: 'should-ignore' }),
    });

    completeIngestionSession(session.id, discovery);
    const analyzed = await analyzeRepositorySession(session);
    saveAnalysisToSession(session.id, analyzed);

    const p = analyzed.profile;
    assert.ok(p);
    assert.equal(p.projectName, 'my-awesome-app');
    assert.equal(p.version, '1.2.3');
    assert.equal(p.description, 'Sample web application');
    assert.equal(p.primaryLanguage, 'javascript');
    assert.equal(p.workspace.isMonorepo, false);
    assert.deepEqual(p.packageManagers, ['npm']);

    // Framework vs tooling classification
    const fwNames = p.frameworks.map((f) => f.name);
    assert.ok(fwNames.includes('Express'));
    assert.ok(fwNames.includes('React'));
    assert.equal(fwNames.includes('Vite'), false);
    assert.equal(fwNames.includes('Axios'), false);

    const toolNames = p.tooling.map((t) => t.name);
    assert.ok(toolNames.includes('Vite'));
    assert.ok(toolNames.includes('Vitest'));
    assert.ok(toolNames.includes('TypeScript'));

    // Scripts
    assert.ok(p.scripts.some((s) => s.name === 'start' && s.command === 'node src/server.js'));

    // README marked as documented
    assert.equal(p.readme.available, true);
    assert.equal(p.readme.source, 'documented');
    assert.ok(p.readme.summary.includes('A fast full-stack demo'));
    assert.ok(p.readme.sections.includes('Installation'));

    // jsconfig extracted cleanly for Stage 1B.2
    assert.equal(p.configurationFiles.length, 1);
    assert.equal(p.configurationFiles[0].type, 'jsconfig');
    assert.equal(p.configurationFiles[0].baseUrl, '.');
    assert.deepEqual(p.configurationFiles[0].paths, { '@/*': ['src/*'] });

    // Entry point explicit confidence
    const serverEntry = p.entryPoints.find((e) => e.path === 'src/server.js');
    assert.ok(serverEntry);
    assert.equal(serverEntry.confidence, 'explicit');

    // Persisted in session and exposed in summary (existing fields preserved)
    assert.equal(session.profile, p);
    assert.equal(analyzed.summary.profile, p);
    assert.equal(analyzed.summary.repositoryId, session.id);
    assert.equal(typeof analyzed.summary.analyzedFiles, 'number');
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Repository Profile: monorepo fixture detects pnpm/npm workspace, apps, packages, and tsconfig', async () => {
  const session = await createIngestionSession({ name: 'mono-repo', source: 'zip' });
  try {
    const discovery = await writeFiles(session.tempDir, {
      'package.json': JSON.stringify({
        name: 'my-monorepo',
        workspaces: ['apps/*', 'packages/*'],
      }),
      'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n  - "packages/*"\n',
      'apps/web/package.json': JSON.stringify({
        name: '@mono/web',
        dependencies: { next: '^15.0.0', react: '^19.0.0' },
      }),
      'packages/shared/package.json': JSON.stringify({
        name: '@mono/shared',
        main: 'src/index.ts',
      }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@shared/*': ['packages/shared/src/*'] },
          moduleResolution: 'bundler',
        },
        references: [{ path: './apps/web' }],
      }),
      'packages/shared/src/index.ts': 'export const shared = 1;',
    });

    completeIngestionSession(session.id, discovery);
    const p = await buildRepositoryProfile(session);

    assert.equal(p.workspace.isMonorepo, true);
    assert.equal(p.workspace.type, 'pnpm');
    assert.equal(p.workspace.members.length, 2);
    assert.equal(p.applications.length, 1);
    assert.equal(p.applications[0].name, '@mono/web');
    assert.equal(p.packages.length, 1);
    assert.equal(p.packages[0].name, '@mono/shared');
    assert.equal(p.configurationFiles[0].type, 'tsconfig');
    assert.deepEqual(p.configurationFiles[0].references, ['./apps/web']);
    assert.ok(p.entryPoints.some((e) => e.path === 'packages/shared/src/index.ts' && e.confidence === 'explicit'));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Repository Profile: handles missing/malformed manifests, large README, and non-monorepo multi-package repos', async () => {
  const session = await createIngestionSession({ name: 'edge-repo', source: 'zip' });
  try {
    const discovery = await writeFiles(session.tempDir, {
      'package.json': '{ invalid json !!!',
      'sub/package.json': JSON.stringify({ name: 'sub-tool' }),
      'README.md': 'Line of text. '.repeat(200),
      'src/index.js': 'export const hi = 1;',
    });

    completeIngestionSession(session.id, discovery);
    const p = await buildRepositoryProfile(session);

    assert.equal(p.workspace.isMonorepo, false);
    assert.ok(p.warnings.some((w) => w.includes('Malformed JSON')));
    assert.equal(p.readme.available, true);
    assert.equal(p.readme.truncated, true);
    assert.ok(p.readme.summary.length <= 803);
    assert.ok(p.entryPoints.some((e) => e.path === 'src/index.js' && e.confidence === 'convention'));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Repository Profile JSONC: string-aware scanner preserves "@/*", "//", "/*", escapes, and handles errors', () => {
  const parsed = parseJsonc(`{
    // full-line comment
    "extends": "./tsconfig.base.json", // inline comment
    "compilerOptions": {
      "baseUrl": ".",
      "note": "literal // and /* not a comment */ and \\"escaped\\"",
      "paths": {
        "@/*": ["src/*"],
        "@utils/*": ["src/utils/*"],
      },
    } /* trailing block comment */
  }`);

  assert.equal(parsed.extends, './tsconfig.base.json');
  assert.equal(parsed.compilerOptions.note, 'literal // and /* not a comment */ and "escaped"');
  assert.deepEqual(parsed.compilerOptions.paths, {
    '@/*': ['src/*'],
    '@utils/*': ['src/utils/*'],
  });

  assert.throws(() => parseJsonc('{ "a": 1 /* unterminated'), /Unterminated block comment/);
});

test('Repository Profile: extracts conditional exports, object bin, exists flag, extends, and conflict warnings', async () => {
  const session = await createIngestionSession({ name: 'exports-conflicts', source: 'zip' });
  try {
    const discovery = await writeFiles(session.tempDir, {
      'package.json': JSON.stringify({
        name: 'conflict-pkg',
        packageManager: 'pnpm@9.0.0',
        workspaces: ['apps/*'],
        bin: { mycli: './bin/cli.js' },
        exports: {
          '.': {
            import: './src/index.js',
            require: './dist/index.cjs',
            node: { default: './src/node.js' },
          },
          './*': './src/*.js',
        },
      }),
      'package-lock.json': '{}',
      'yarn.lock': '',
      'pnpm-workspace.yaml': 'packages:\n  - "packages/*"\n  - "apps/**"\n',
      'tsconfig.json': JSON.stringify({
        extends: './tsconfig.base.json',
        compilerOptions: {
          paths: { '@/*': ['src/*'] },
        },
      }),
      'src/index.js': 'export const ok = true;',
      'src/node.js': 'export const nodeOk = true;',
      'bin/cli.js': '#!/usr/bin/env node\n',
    });

    completeIngestionSession(session.id, discovery);
    const p = await buildRepositoryProfile(session);

    // Explicit packageManager takes deterministic precedence
    assert.deepEqual(p.packageManagers, ['pnpm']);

    // Structured exports, object bin, wildcard skipped, exists flags accurate
    const idxEntry = p.entryPoints.find((e) => e.path === 'src/index.js');
    const cjsEntry = p.entryPoints.find((e) => e.path === 'dist/index.cjs');
    const nodeEntry = p.entryPoints.find((e) => e.path === 'src/node.js');
    const binEntry = p.entryPoints.find((e) => e.path === 'bin/cli.js');
    assert.equal(idxEntry?.exists, true);
    assert.equal(cjsEntry?.exists, false);
    assert.equal(nodeEntry?.exists, true);
    assert.equal(binEntry?.exists, true);
    assert.equal(p.entryPoints.some((e) => e.path.includes('*')), false);

    // extends extracted
    assert.equal(p.configurationFiles[0].extends, './tsconfig.base.json');

    // Conflict & unsupported glob warnings emitted
    assert.ok(p.warnings.some((w) => w.includes('Conflicting lockfile indicators')));
    assert.ok(p.warnings.some((w) => w.includes('Declared packageManager (pnpm) conflicts')));
    assert.ok(p.warnings.some((w) => w.includes('Both package.json workspaces and pnpm-workspace.yaml')));
    assert.ok(p.warnings.some((w) => w.includes('Unsupported workspace glob pattern')));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
