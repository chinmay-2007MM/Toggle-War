import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  InvestigationValidationError,
  investigateRepositoryBug,
  parseStackTrace,
} from '../src/services/codeInvestigationService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  cleanupIngestionSession,
  completeIngestionSession,
  createIngestionSession,
  saveAnalysisToSession,
} from '../src/services/sessionStore.js';

async function buildSampleRepoSession() {
  const session = await createIngestionSession({ name: 'bug-inv-repo', source: 'zip' });
  const files = {
    'package.json': JSON.stringify({
      name: 'bug-inv-repo',
      dependencies: { express: '^4.21.0' },
    }),
    'src/services/authService.js': [
      'export async function verifyUser(email, password) {',
      '  if (!email) throw new Error("Missing email");',
      '  return { id: 1, email };',
      '}',
    ].join('\n'),
    'src/controllers/authController.js': [
      "import { verifyUser } from '../services/authService.js';",
      'export async function loginHandler(req, res) {',
      '  const user = await verifyUser(req.body.email, req.body.password);',
      '  return res.json({ ok: true, user });',
      '}',
    ].join('\n'),
    'src/routes/authRoutes.js': [
      "import { Router } from 'express';",
      "import { loginHandler } from '../controllers/authController.js';",
      'const router = Router();',
      "router.post('/api/auth/login', loginHandler);",
      'export default router;',
    ].join('\n'),
    'src/utils/unrelated.js': 'export function formatDate(d) { return String(d); }\n',
  };

  const discovered = [];
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(session.tempDir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
    const ext = path.posix.extname(relPath);
    discovered.push({
      relativePath: relPath,
      extension: ext,
      language: ext === '.json' ? 'json' : 'javascript',
      size: Buffer.byteLength(content),
    });
  }

  completeIngestionSession(session.id, {
    totalFiles: discovered.length,
    supportedFiles: discovered.length,
    excludedFiles: 0,
    languages: { javascript: 4, json: 1 },
    files: discovered,
  });
  saveAnalysisToSession(session.id, await analyzeRepositorySession(session));
  return session;
}

test('Stack Trace Parser: parses V8, SpiderMonkey, external frames, and ignores malformed lines', () => {
  const trace = [
    'Error: Missing email',
    '    at verifyUser (/app/src/services/authService.js:2:22)',
    '    at async loginHandler (D:\\repo\\src\\controllers\\authController.js:3:16)',
    '    at Layer.handle (/app/node_modules/express/lib/router/layer.js:95:5)',
    '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    'loginHandler@src/controllers/authController.js:3:16',
    'garbage line without frame syntax',
  ].join('\n');

  const frames = parseStackTrace(trace);
  assert.equal(frames.length, 5);
  assert.equal(frames[0].functionName, 'verifyUser');
  assert.equal(frames[0].line, 2);
  assert.equal(frames[0].isExternal, false);
  assert.equal(frames[2].isExternal, true);
  assert.equal(frames[3].isExternal, true);
  assert.equal(frames[4].functionName, 'loginHandler');
});

test('Graph-Neighborhood Retrieval: expands 1-hop neighbors, deduplicates excerpts, and attaches reasons', async () => {
  const session = await buildSampleRepoSession();
  try {
    const ctx = await retrieveRepositoryContext(session, 'verifyUser email error', {
      hintPaths: ['src/services/authService.js'],
      endpoint: '/api/auth/login',
      method: 'POST',
    });

    const excerptPaths = ctx.sourceExcerpts.map((e) => e.filePath);
    assert.equal(new Set(excerptPaths).size, excerptPaths.length);
    assert.ok(excerptPaths.includes('src/services/authService.js'));
    assert.ok(excerptPaths.includes('src/controllers/authController.js'));
    assert.equal(excerptPaths.includes('src/utils/unrelated.js'), false);
    assert.ok(ctx.repository.profile);
    assert.ok(ctx.sourceExcerpts[0].selectionReasons.length > 0);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Bug Investigation: validates empty input, matches stack trace + endpoint, and falls back deterministically', async () => {
  const session = await buildSampleRepoSession();
  try {
    await assert.rejects(
      () => investigateRepositoryBug(session, {}),
      (err) => err instanceof InvestigationValidationError && err.code === 'EMPTY_INVESTIGATION_INPUT'
    );

    const det = await investigateRepositoryBug(
      session,
      {
        description: 'Login fails when email is missing',
        method: 'POST',
        endpoint: '/api/auth/login',
        stackTrace: 'Error: Missing email\n    at verifyUser (/app/src/services/authService.js:2:22)',
      },
      { geminiDeps: { apiKey: '', model: 'gemini-3.5-flash-lite' } }
    );

    assert.equal(det.aiAvailable, false);
    assert.equal(det.fallbackUsed, false);
    assert.equal(det.stackFramesMatched.length, 1);
    assert.equal(det.stackFramesMatched[0].matchedPath, 'src/services/authService.js');
    assert.equal(det.relevantRoute?.label, 'POST /api/auth/login');
    assert.equal(det.potentialCauses[0].kind, 'hypothesis');
    assert.ok(det.evidence.some((e) => e.filePath === 'src/services/authService.js'));
  } finally {
    await cleanupIngestionSession(session.id);
  }
});

test('Bug Investigation: validates AI output, strips fabricated paths, and handles malformed/error responses', async () => {
  const session = await buildSampleRepoSession();
  try {
    const aiRes = await investigateRepositoryBug(
      session,
      {
        description: 'Crash in loginHandler',
        stackTrace: '    at loginHandler (src/controllers/authController.js:3:10)',
      },
      {
        geminiDeps: {
          apiKey: 'AIzaMockKey',
          model: 'gemini-3.5-flash-lite',
          generateContent: async () => ({
            text: JSON.stringify({
              summary: 'loginHandler passes req.body.email without guarding req.body.',
              potentialCauses: [
                {
                  title: 'Unchecked req.body access',
                  kind: 'fact',
                  confidence: 'high',
                  explanation: 'Line 3 reads req.body.email directly.',
                  filePath: 'src/controllers/authController.js',
                  lineStart: 3,
                  lineEnd: 3,
                },
                {
                  title: 'Fabricated cause',
                  kind: 'fact',
                  confidence: 'high',
                  explanation: 'Made up.',
                  filePath: 'src/ghost/nonexistent.js',
                  lineStart: 1,
                  lineEnd: 2,
                },
              ],
              evidence: [
                {
                  filePath: 'src/controllers/authController.js',
                  lineStart: 2,
                  lineEnd: 4,
                  description: 'Direct req.body usage',
                },
                {
                  filePath: 'src/ghost/nonexistent.js',
                  lineStart: 1,
                  lineEnd: 2,
                  description: 'Should be stripped',
                },
              ],
              debuggingSteps: ['Log req.body safely before verifyUser call.'],
              missingInformation: ['Exact HTTP request headers and body.'],
              confidence: 'medium',
            }),
          }),
        },
      }
    );

    assert.equal(aiRes.aiAvailable, true);
    assert.equal(aiRes.evidence.length, 1);
    assert.equal(aiRes.evidence[0].filePath, 'src/controllers/authController.js');
    assert.equal(aiRes.potentialCauses[0].kind, 'fact');
    assert.equal(aiRes.potentialCauses[1].kind, 'hypothesis');
    assert.equal(aiRes.potentialCauses[1].filePath, null);

    // Malformed JSON -> deterministic fallback
    const malformed = await investigateRepositoryBug(
      session,
      { description: 'Login error in authService' },
      {
        geminiDeps: {
          apiKey: 'AIzaMockKey',
          model: 'gemini-3.5-flash-lite',
          generateContent: async () => ({ text: 'not-json' }),
        },
      }
    );
    assert.equal(malformed.aiAvailable, false);
    assert.equal(malformed.fallbackUsed, true);

    // Insufficient evidence -> honest low confidence without calling Gemini
    const insufficient = await investigateRepositoryBug(
      session,
      { description: 'quantumFluxError in marsRover.rs' },
      {
        geminiDeps: {
          apiKey: 'AIzaMockKey',
          model: 'gemini-3.5-flash-lite',
          generateContent: async () => {
            throw new Error('Must not call Gemini with zero evidence');
          },
        },
      }
    );
    assert.equal(insufficient.confidence, 'low');
    assert.equal(insufficient.aiAvailable, false);
  } finally {
    await cleanupIngestionSession(session.id);
  }
});
