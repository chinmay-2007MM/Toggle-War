import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { createApp } from '../src/app.js';
import { parseSourceContent } from '../src/services/astParserService.js';
import { resolveImportTarget } from '../src/services/dependencyResolverService.js';
import { extractRoutesFromParsedFile } from '../src/services/routeAnalysisService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { cleanupIngestionSession } from '../src/services/sessionStore.js';

// --- AST PARSING TESTS (1 - 9) ---

test('AST 1-6: extracts function declarations, arrow functions, classes, imports, and exports', () => {
  const code = `
import React, { useState, useEffect } from 'react';
import { login } from '../services/authService';

export function authenticate(user, password) {
  return login(user, password);
}

export const formatUser = async (u) => {
  return u.name;
};

export class AuthController {
  constructor(service) {
    this.service = service;
  }
  async handleLogin(req, res) {
    return res.json({ ok: true });
  }
}

export default authenticate;
`;

  const parsed = parseSourceContent('src/controllers/auth.js', code, '.js');
  assert.equal(parsed.ok, true);

  // 4 & 5: Named + Default imports
  assert.equal(parsed.imports.length, 2);
  assert.equal(parsed.imports[0].defaultImport, 'React');
  assert.deepEqual(parsed.imports[0].namedImports, ['useState', 'useEffect']);
  assert.deepEqual(parsed.imports[1].namedImports, ['login']);

  // 1 & 2: Function declaration & Arrow function
  const fnDecl = parsed.functions.find((f) => f.name === 'authenticate');
  assert.ok(fnDecl);
  assert.equal(fnDecl.kind, 'declaration');
  assert.deepEqual(fnDecl.params, ['user', 'password']);

  const arrowFn = parsed.functions.find((f) => f.name === 'formatUser');
  assert.ok(arrowFn);
  assert.equal(arrowFn.kind, 'arrow');
  assert.equal(arrowFn.isAsync, true);

  // 3: Class extraction
  assert.equal(parsed.classes.length, 1);
  assert.equal(parsed.classes[0].name, 'AuthController');
  assert.equal(parsed.classes[0].hasConstructor, true);
  assert.equal(parsed.classes[0].methods[0].name, 'handleLogin');

  // 6: Exports
  assert.ok(parsed.exports.some((e) => e.kind === 'default'));
  assert.ok(parsed.exports.some((e) => e.kind === 'named' && e.name === 'authenticate'));
  assert.ok(parsed.exports.some((e) => e.kind === 'named' && e.name === 'AuthController'));
});

test('AST 7: detects JSX components and component usages', () => {
  const code = `
import Header from './Header';

export function Dashboard() {
  return (
    <div>
      <Header />
    </div>
  );
}
`;
  const parsed = parseSourceContent('src/Dashboard.jsx', code, '.jsx');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.components.length, 1);
  assert.equal(parsed.components[0].name, 'Dashboard');
  assert.equal(parsed.jsxUsages.length, 1);
  assert.equal(parsed.jsxUsages[0].componentName, 'Header');
});

test('AST 8: extracts static Express routes and marks dynamic routes unresolved', () => {
  const code = `
import express from 'express';
const router = express.Router();
router.get('/users', listUsers);
router.post('/login', handleLogin);
router.delete(dynamicPath, removeUser);
`;
  const parsed = parseSourceContent('src/routes/users.js', code, '.js');
  const routes = extractRoutesFromParsedFile(parsed);

  assert.equal(routes.length, 3);
  assert.deepEqual(
    routes.map((r) => ({ method: r.method, path: r.path, handler: r.handlerName, status: r.resolutionStatus })),
    [
      { method: 'GET', path: '/users', handler: 'listUsers', status: 'resolved' },
      { method: 'POST', path: '/login', handler: 'handleLogin', status: 'resolved' },
      { method: 'DELETE', path: null, handler: 'removeUser', status: 'unresolved' },
    ]
  );
});

test('AST 9: handles malformed files gracefully without throwing', () => {
  const brokenCode = `export function broken( { return ;;;`;
  const parsed = parseSourceContent('src/broken.js', brokenCode, '.js');
  assert.equal(parsed.ok, false);
  assert.ok(parsed.error);
});

// --- DEPENDENCY RESOLUTION TESTS (10 - 15) ---

test('Dependency 10-15: resolves relative, extension, index, external, unresolved, and root boundary', () => {
  const files = new Set([
    'src/app.js',
    'src/services/authService.ts',
    'src/components/Header/index.jsx',
  ]);

  // 10 & 11: Relative + extension resolution
  const authDep = resolveImportTarget('src/app.js', './services/authService', files);
  assert.equal(authDep.resolutionStatus, 'resolved');
  assert.equal(authDep.targetPath, 'src/services/authService.ts');

  // 12: Index file resolution
  const headerDep = resolveImportTarget('src/app.js', './components/Header', files);
  assert.equal(headerDep.resolutionStatus, 'resolved');
  assert.equal(headerDep.targetPath, 'src/components/Header/index.jsx');

  // 13: External package classification
  const extDep = resolveImportTarget('src/app.js', '@xyflow/react', files);
  assert.equal(extDep.resolutionStatus, 'external');
  assert.equal(extDep.packageName, '@xyflow/react');

  // 14: Unresolved local import
  const missingDep = resolveImportTarget('src/app.js', './doesNotExist', files);
  assert.equal(missingDep.resolutionStatus, 'unresolved');

  // 15: Repository root boundary protection
  const escapeDep = resolveImportTarget('src/app.js', '../../../etc/passwd', files);
  assert.equal(escapeDep.resolutionStatus, 'unresolved_out_of_bounds');
});

// --- GRAPH & API INTEGRATION TESTS (16 - 24) ---

test('Graph & API 16-24: analyzes ingested repo, builds stable graph, and serves /analyze, /graph, /analysis', async () => {
  const app = createApp();
  const server = app.listen(0);
  let sessionId;

  try {
    const { port } = server.address();
    const zip = new AdmZip();
    zip.addFile(
      'src/server.js',
      Buffer.from(`
import express from 'express';
import { loginUser } from './services/auth';
const app = express();
app.post('/api/login', loginUser);
`)
    );
    zip.addFile(
      'src/services/auth.js',
      Buffer.from(`
export function loginUser(req, res) {
  return res.json({ ok: true });
}
`)
    );
    zip.addFile('src/broken.js', Buffer.from('function bad( {'));

    const form = new FormData();
    form.append('file', new Blob([zip.toBuffer()], { type: 'application/zip' }), 'sample.zip');

    const ingestRes = await fetch(`http://127.0.0.1:${port}/api/repos/ingest/zip`, {
      method: 'POST',
      body: form,
    });
    assert.equal(ingestRes.status, 200);
    const ingestBody = await ingestRes.json();
    sessionId = ingestBody.repository.id;

    // 22: Invalid session handling
    const missingRes = await fetch(`http://127.0.0.1:${port}/api/repos/non-existent-id/analyze`, {
      method: 'POST',
    });
    assert.equal(missingRes.status, 404);

    // 21: Valid repository analysis
    const analyzeRes = await fetch(`http://127.0.0.1:${port}/api/repos/${sessionId}/analyze`, {
      method: 'POST',
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = await analyzeRes.json();
    assert.equal(analyzeBody.success, true);
    assert.equal(analyzeBody.analysis.analyzedFiles, 2);
    assert.equal(analyzeBody.analysis.failedFiles, 1);
    assert.equal(analyzeBody.analysis.routes, 1);
    assert.equal(analyzeBody.analysis.functions, 1);

    // 23: Graph retrieval
    const graphRes = await fetch(`http://127.0.0.1:${port}/api/repos/${sessionId}/graph`);
    assert.equal(graphRes.status, 200);
    const graphBody = await graphRes.json();
    assert.equal(graphBody.success, true);

    const { nodes, edges } = graphBody.graph;
    // 16 & 18: Stable node IDs
    const serverNode = nodes.find((n) => n.id === 'file:src/server.js');
    const authNode = nodes.find((n) => n.id === 'file:src/services/auth.js');
    const routeNode = nodes.find((n) => n.type === 'api_route');
    assert.ok(serverNode);
    assert.ok(authNode);
    assert.ok(routeNode);
    assert.equal(routeNode.label, 'POST /api/login');

    // 17, 19, 20: Evidence-backed edges with line numbers
    const importEdge = edges.find(
      (e) => e.type === 'IMPORTS' && e.source === 'file:src/server.js' && e.target === 'file:src/services/auth.js'
    );
    assert.ok(importEdge);
    assert.equal(importEdge.line, 3);
    assert.equal(importEdge.resolutionStatus, 'resolved');

    // 24: Analysis metadata retrieval
    const metaRes = await fetch(`http://127.0.0.1:${port}/api/repos/${sessionId}/analysis`);
    assert.equal(metaRes.status, 200);
    const metaBody = await metaRes.json();
    assert.equal(metaBody.analysis.failedFileDetails.length, 1);
    assert.equal(metaBody.analysis.failedFileDetails[0].relativePath, 'src/broken.js');
  } finally {
    if (sessionId) {
      await cleanupIngestionSession(sessionId);
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
