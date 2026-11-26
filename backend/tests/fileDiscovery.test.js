import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';

async function withTempRepo(files, fn) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-discovery-'));
  try {
    for (const [relPath, content] of files) {
      const fullPath = path.join(root, relPath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content);
    }
    return await fn(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

test('File discovery: discovers valid JS/TS and web source files', async () => {
  await withTempRepo(
    [
      ['src/index.js', 'console.log("hi");'],
      ['src/App.tsx', 'export default function App() { return null; }'],
      ['README.md', '# Repo'],
      ['package.json', '{}'],
    ],
    async (root) => {
      const result = await discoverRepositoryFiles(root);
      assert.equal(result.totalFiles, 4);
      assert.equal(result.supportedFiles, 4);
      assert.equal(result.excludedFiles, 0);
      assert.equal(result.languages.javascript, 1);
      assert.equal(result.languages.typescript, 1);
      assert.equal(result.languages.markdown, 1);
      assert.equal(result.languages.json, 1);
    }
  );
});

test('File discovery: excludes node_modules, .git, and build directories', async () => {
  await withTempRepo(
    [
      ['src/main.js', 'export const x = 1;'],
      ['node_modules/pkg/index.js', 'module.exports = {};'],
      ['.git/config', '[core]'],
      ['dist/bundle.js', 'var a=1;'],
      ['build/output.js', 'var b=2;'],
      ['.next/server.js', 'var c=3;'],
    ],
    async (root) => {
      const result = await discoverRepositoryFiles(root);
      assert.equal(result.supportedFiles, 1);
      assert.deepEqual(
        result.files.map((f) => f.relativePath),
        ['src/main.js']
      );
    }
  );
});

test('File discovery: excludes .env, credentials, and binary files', async () => {
  await withTempRepo(
    [
      ['src/api.ts', 'export const api = true;'],
      ['.env', 'API_KEY=secret'],
      ['.env.production', 'API_KEY=prod-secret'],
      ['certs/private.pem', '-----BEGIN PRIVATE KEY-----'],
      ['assets/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])],
      ['bin/tool.exe', Buffer.from([0x4d, 0x5a])],
    ],
    async (root) => {
      const result = await discoverRepositoryFiles(root);
      assert.equal(result.supportedFiles, 1);
      assert.equal(result.excludedFiles, 5);
      assert.equal(result.files[0].relativePath, 'src/api.ts');
    }
  );
});

test('File discovery: excludes oversized files', async () => {
  await withTempRepo(
    [
      ['small.js', 'const a = 1;'],
      ['huge.js', 'a'.repeat(500)],
    ],
    async (root) => {
      const result = await discoverRepositoryFiles(root, { maxFileSizeBytes: 100 });
      assert.equal(result.totalFiles, 2);
      assert.equal(result.supportedFiles, 1);
      assert.equal(result.excludedFiles, 1);
      assert.equal(result.files[0].relativePath, 'small.js');
    }
  );
});

test('File discovery: enforces maximum file-count limit', async () => {
  await withTempRepo(
    [
      ['a.js', '1'],
      ['b.js', '2'],
      ['c.js', '3'],
    ],
    async (root) => {
      await assert.rejects(
        () => discoverRepositoryFiles(root, { maxFiles: 2 }),
        { code: 'FILE_COUNT_LIMIT_EXCEEDED', statusCode: 413 }
      );
    }
  );
});
