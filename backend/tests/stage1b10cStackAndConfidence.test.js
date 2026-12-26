import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import {
  investigateRepositoryBug,
  parseStackTrace,
} from '../src/services/codeInvestigationService.js';

async function createPolyglotTestRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b10c-'));
  const files = {
    'backend/apps/search/parser.py':
      'def parse_query(raw):\n    if not raw:\n        raise ValueError("empty query")\n    return raw.strip()\n',
    'backend/apps/search/views.py':
      'from apps.search.parser import parse_query\ndef search_view(request):\n    return parse_query(request.GET.get("q"))\n',
    'backend/apps/api/mutations.py':
      'import strawberry\n@strawberry.type\nclass Mutation:\n    @strawberry.mutation(permission_classes=[IsAuthenticated])\n    def create_item(self):\n        return None\n',
    'frontend/src/ops.ts':
      'export const CREATE_ITEM = gql`mutation CreateItem { createItem { id } }`;\n',
    'frontend/src/handler.js':
      'export function handleClick() {\n  throw new Error("boom");\n}\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }

  const discovery = await discoverRepositoryFiles(dir);
  const session = {
    id: 'sess-1b10c',
    name: 'poly-1b10c',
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

function mockGemini(payload) {
  return {
    apiKey: 'mock-key',
    model: 'gemini-3.5-flash-lite',
    generateContent: async () => ({
      text: JSON.stringify(payload),
    }),
  };
}

test('Stage 1B.10C (1-6): Python tracebacks, chained exceptions, external frames, malformed paths, and JS/TS regression', () => {
  // 1 & 2. Valid Python traceback with multiple frames (Unix + Windows)
  const pyTrace = `
Traceback (most recent call last):
  File "C:\\repo\\backend\\apps\\search\\views.py", line 3, in search_view
    return parse_query(request.GET.get("q"))
  File "/app/backend/apps/search/parser.py", line 3, in parse_query
    raise ValueError("empty query")
ValueError: empty query
`;
  const frames = parseStackTrace(pyTrace);
  assert.equal(frames.length, 2);
  assert.equal(frames[0].language, 'python');
  assert.equal(frames[0].line, 3);
  assert.equal(frames[0].functionName, 'search_view');
  assert.equal(frames[1].functionName, 'parse_query');
  assert.equal(frames[0].isExternal, false);

  // 3. Chained Python exceptions increment chainIndex
  const chainedTrace = `
Traceback (most recent call last):
  File "backend/apps/search/parser.py", line 3, in parse_query
ValueError: empty query

During handling of the above exception, another exception occurred:

Traceback (most recent call last):
  File "backend/apps/search/views.py", line 3, in search_view
RuntimeError: search failed
`;
  const chained = parseStackTrace(chainedTrace);
  assert.equal(chained.length, 2);
  assert.equal(chained[0].chainIndex, 0);
  assert.equal(chained[1].chainIndex, 1);

  // 4. External-library frames
  const extTrace = `
  File "/usr/local/lib/python3.12/site-packages/django/core/handlers/base.py", line 197, in _get_response
  File "<frozen importlib._bootstrap>", line 120, in _load
`;
  const ext = parseStackTrace(extTrace);
  assert.equal(ext.length, 2);
  assert.equal(ext[0].isExternal, true);
  assert.equal(ext[1].isExternal, true);

  // 5. Missing and malformed lines ignored safely
  const malformed = 'not a trace\nFile "broken.py"\nFile "", line abc, in fn\n';
  assert.equal(parseStackTrace(malformed).length, 0);

  // 6. Existing JS/TS V8 + SpiderMonkey regression
  const jsTrace = `
Error: boom
    at handleClick (frontend/src/handler.js:2:9)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)
render@frontend/src/handler.js:1:1
`;
  const jsFrames = parseStackTrace(jsTrace);
  assert.equal(jsFrames.length, 3);
  assert.equal(jsFrames[0].functionName, 'handleClick');
  assert.equal(jsFrames[0].isExternal, false);
  assert.equal(jsFrames[1].isExternal, true);
  assert.equal(jsFrames[2].functionName, 'render');
});

test('Stage 1B.10C (7-12): diagnostic classification and deterministic server-side confidence calibration', async () => {
  const { session, dir } = await createPolyglotTestRepo();
  try {
    // Python traceback matches real repository file
    const pyInv = await investigateRepositoryBug(
      session,
      {
        description: 'Empty search query crashes parser',
        stackTrace: '  File "backend/apps/search/parser.py", line 3, in parse_query\nValueError: empty query',
      },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.equal(pyInv.stackFramesMatched.length, 1);
    assert.equal(pyInv.stackFramesMatched[0].matchedPath, 'backend/apps/search/parser.py');

    // 7. High-confidence answer with zero evidence MUST be downgraded to LOW
    const noEv = await investigateRepositoryBug(
      session,
      { description: 'search parser fails' },
      {
        geminiDeps: mockGemini({
          summary: 'Parser might fail.',
          potentialCauses: [],
          evidence: [],
          confidence: 'high',
        }),
      }
    );
    assert.equal(noEv.confidence, 'low');

    // 8. Fact/root_cause without valid file/line support downgraded to hypothesis
    const badCause = await investigateRepositoryBug(
      session,
      { description: 'search parser fails' },
      {
        geminiDeps: mockGemini({
          summary: 'Speculative diagnosis.',
          potentialCauses: [
            {
              title: 'Unbacked root cause',
              kind: 'root_cause',
              confidence: 'high',
              explanation: 'Claimed without line support.',
              filePath: 'backend/apps/search/parser.py',
            },
            {
              title: 'Unbacked fact',
              kind: 'fact',
              confidence: 'high',
              explanation: 'Claimed for non-allowed file.',
              filePath: 'does/not/exist.py',
            },
          ],
          evidence: [],
          confidence: 'high',
        }),
      }
    );
    assert.equal(badCause.potentialCauses[0].kind, 'hypothesis');
    assert.equal(badCause.potentialCauses[0].diagnosticStatus, 'unconfirmed_hypothesis');
    assert.equal(badCause.potentialCauses[1].kind, 'hypothesis');
    assert.equal(badCause.confidence, 'low');

    // 9. Hypothesis with relevant evidence caps at MEDIUM
    const hyp = await investigateRepositoryBug(
      session,
      { description: 'search parser fails' },
      {
        geminiDeps: mockGemini({
          summary: 'Input validation hypothesis.',
          potentialCauses: [
            {
              title: 'Possible empty input',
              kind: 'hypothesis',
              confidence: 'high',
              explanation: 'parse_query raises on empty raw.',
              filePath: 'backend/apps/search/parser.py',
              lineStart: 2,
              lineEnd: 3,
            },
          ],
          evidence: [
            {
              filePath: 'backend/apps/search/parser.py',
              lineStart: 2,
              lineEnd: 3,
              description: 'Raises ValueError on empty raw',
            },
          ],
          confidence: 'high',
        }),
      }
    );
    assert.equal(hyp.potentialCauses[0].confidence, 'medium');
    assert.equal(hyp.confidence, 'medium');

    // 10. Configuration-dependent diagnosis preserves distinct status
    const cfg = await investigateRepositoryBug(
      session,
      { description: 'search parser fails' },
      {
        geminiDeps: mockGemini({
          summary: 'Depends on runtime config.',
          potentialCauses: [
            {
              title: 'Missing env config',
              kind: 'configuration_dependent',
              confidence: 'high',
              explanation: 'Depends on runtime env.',
            },
          ],
          evidence: [],
          confidence: 'high',
        }),
      }
    );
    assert.equal(cfg.potentialCauses[0].diagnosticStatus, 'configuration_dependent');
    assert.equal(cfg.potentialCauses[0].confidence, 'low');

    // 11. Negative claim with incomplete coverage caps at LOW
    session.analysis = { ...session.analysis, pendingFiles: 10 };
    const neg = await investigateRepositoryBug(
      session,
      { description: 'search parser fails' },
      {
        geminiDeps: mockGemini({
          summary: 'No evidence of a payment integration was found.',
          potentialCauses: [],
          evidence: [],
          confidence: 'high',
        }),
      }
    );
    assert.equal(neg.confidence, 'low');

    // 12. Evidence-backed diagnosis WITH cross-language execution path + explicit runtime error allows HIGH
    session.analysis = { ...session.analysis, pendingFiles: 0 };
    const backed = await investigateRepositoryBug(
      session,
      {
        description: 'create_item mutation fails',
        errorMessage: 'IsAuthenticated permission denied',
      },
      {
        geminiDeps: mockGemini({
          summary: 'create_item requires IsAuthenticated permission.',
          potentialCauses: [
            {
              title: 'Permission gate on create_item',
              kind: 'root_cause',
              confidence: 'high',
              explanation: 'Mutation enforces IsAuthenticated.',
              filePath: 'backend/apps/api/mutations.py',
              lineStart: 4,
              lineEnd: 5,
            },
          ],
          evidence: [
            {
              filePath: 'frontend/src/ops.ts',
              lineStart: 1,
              lineEnd: 1,
              description: 'CreateItem mutation',
            },
            {
              filePath: 'backend/apps/api/mutations.py',
              lineStart: 4,
              lineEnd: 5,
              description: 'create_item requires IsAuthenticated',
            },
          ],
          confidence: 'high',
        }),
      }
    );
    assert.equal(backed.potentialCauses[0].diagnosticStatus, 'root_cause_candidate');
    assert.equal(backed.confidence, 'high');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.10C.1: single-language HIGH confidence, duplicate-span guard, coverage cap, and insufficient evidence', async () => {
  const { calibrateInvestigationConfidence } = await import(
    '../src/services/codeInvestigationService.js'
  );

  // A. Single-language Python-only root cause across 2 independent files (NO cross-language path) -> HIGH
  const singleLangHigh = calibrateInvestigationConfidence({
    requestedConfidence: 'high',
    summary: 'search_view passes unvalidated query to parse_query which raises ValueError.',
    evidence: [
      { filePath: 'backend/apps/search/views.py', lineStart: 3, lineEnd: 3 },
      { filePath: 'backend/apps/search/parser.py', lineStart: 2, lineEnd: 3 },
    ],
    potentialCauses: [
      {
        kind: 'root_cause',
        filePath: 'backend/apps/search/parser.py',
        lineStart: 2,
        lineEnd: 3,
      },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(singleLangHigh, 'high');

  // B. Same single-language root cause with incomplete repo coverage -> capped at MEDIUM
  const incompleteCap = calibrateInvestigationConfidence({
    requestedConfidence: 'high',
    summary: 'search_view passes unvalidated query to parse_query.',
    evidence: [
      { filePath: 'backend/apps/search/views.py', lineStart: 3, lineEnd: 3 },
      { filePath: 'backend/apps/search/parser.py', lineStart: 2, lineEnd: 3 },
    ],
    potentialCauses: [
      {
        kind: 'root_cause',
        filePath: 'backend/apps/search/parser.py',
        lineStart: 2,
        lineEnd: 3,
      },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 5 } } },
  });
  assert.equal(incompleteCap, 'medium');

  // C. Duplicate citations to the exact same line range in one file MUST NOT qualify for HIGH
  const dupSpanCap = calibrateInvestigationConfidence({
    requestedConfidence: 'high',
    summary: 'Duplicate citation to the same line.',
    evidence: [
      { filePath: 'backend/apps/search/parser.py', lineStart: 2, lineEnd: 3 },
      { filePath: 'backend/apps/search/parser.py', lineStart: 2, lineEnd: 3 },
    ],
    potentialCauses: [
      {
        kind: 'root_cause',
        filePath: 'backend/apps/search/parser.py',
        lineStart: 2,
        lineEnd: 3,
      },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(dupSpanCap, 'medium');

  // D. Python-only traceback with line-backed root cause (no cross-language path) -> HIGH
  const pyTracebackHigh = calibrateInvestigationConfidence({
    requestedConfidence: 'high',
    summary: 'Empty query raises ValueError at parser.py:3.',
    evidence: [
      { filePath: 'backend/apps/search/parser.py', lineStart: 2, lineEnd: 3 },
    ],
    potentialCauses: [
      {
        kind: 'root_cause',
        filePath: 'backend/apps/search/parser.py',
        lineStart: 3,
        lineEnd: 3,
      },
    ],
    matchedFrames: [{ matchedPath: 'backend/apps/search/parser.py', line: 3 }],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(pyTracebackHigh, 'high');

  // E. Insufficient evidence -> LOW even if model requests HIGH
  const insuffLow = calibrateInvestigationConfidence({
    requestedConfidence: 'high',
    summary: 'Could not locate relevant code.',
    evidence: [],
    potentialCauses: [],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(insuffLow, 'low');
});

test('Stage 1B.10C.2: domain mismatch manifest-only LOW, calibration reasons, execution-path relevance, and POST vs Post disambiguation', async () => {
  const { calibrateInvestigationConfidenceWithReason } = await import(
    '../src/services/codeInvestigationService.js'
  );
  const { retrieveRepositoryContext } = await import(
    '../src/services/repositoryContextService.js'
  );

  // 1. ZzzQuantumBlockchainLedger against invoice-calc with pyproject.toml citation -> LOW
  const mismatch = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary:
      "The bug report mentions 'ZzzQuantumBlockchainLedger settlement timeout', but pyproject.toml indicates invoice-calc with no blockchain or settlement modules present.",
    evidence: [{ filePath: 'pyproject.toml', lineStart: 1, lineEnd: 4 }],
    potentialCauses: [
      {
        title: 'Mismatch between reported bug domain and repository scope',
        kind: 'fact',
        filePath: 'pyproject.toml',
        lineStart: 1,
        lineEnd: 1,
      },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(mismatch.confidence, 'low');
  assert.equal(mismatch.rule, 'domain_mismatch_no_diagnostic_evidence');
  assert.equal(mismatch.diagnosticEvidenceCount, 0);
  assert.equal(mismatch.contextualEvidenceCount, 1);

  // 2. Manifest-only citation without mismatch phrasing -> STILL LOW
  const manifestOnly = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary: 'Could not locate matching handler.',
    evidence: [{ filePath: 'package.json', lineStart: 1, lineEnd: 10 }],
    potentialCauses: [],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 5, pendingFiles: 0 } } },
  });
  assert.equal(manifestOnly.confidence, 'low');
  assert.equal(manifestOnly.rule, 'contextual_manifest_only_insufficient_evidence');

  // 3. Auditable single-language HIGH reason
  const singleLang = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary: 'Root cause across parser and view.',
    evidence: [
      { filePath: 'backend/parser.py', lineStart: 2, lineEnd: 5 },
      { filePath: 'backend/views.py', lineStart: 10, lineEnd: 12 },
    ],
    potentialCauses: [
      { kind: 'root_cause', filePath: 'backend/parser.py', lineStart: 3, lineEnd: 4 },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 4, pendingFiles: 0 } } },
  });
  assert.equal(singleLang.confidence, 'high');
  assert.equal(singleLang.rule, 'single_language_multi_file_root_cause');

  // 4. Unrelated GraphQL cross-language links filtered OUT of routing/search investigations
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b10c2-'));
  try {
    const files = {
      'backend/src/apps/common/search/query_parser.py': 'def parse_query(q):\n    return q\n',
      'backend/src/apps/common/middlewares/csrf_referer_fallback.py': 'class CsrfRefererFallbackMiddleware:\n    pass\n',
      'backend/src/apps/owasp/models/post.py': 'class Post:\n    title = "hi"\n',
      'frontend/src/components/PostCard.tsx': 'export function PostCard() { return null; }\n',
      'frontend/src/server/fetchCsrfToken.ts': 'export async function fetchCsrfToken() { return fetch("/csrf/"); }\n',
      'backend/src/apps/mentorship/mutations/module.py': 'import strawberry\n@strawberry.type\nclass M:\n    @strawberry.mutation\n    def create_module(self):\n        return None\n',
      'frontend/src/server/mutations/moduleMutations.ts': 'export const CREATE_MODULE = gql`mutation CreateModule { createModule { id } }`;\n',
    };
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, content, 'utf8');
    }
    const discovery = await discoverRepositoryFiles(dir);
    const session = {
      id: 'sess-1b10c2',
      name: 'rel-1b10c2',
      source: 'github',
      tempDir: dir,
      discovery,
      traces: new Map(),
      impactAnalyses: new Map(),
    };
    const analyzed = await analyzeRepositorySession(session);
    Object.assign(session, {
      graph: analyzed.graph,
      analysis: analyzed.summary,
      profile: analyzed.profile,
      parsedFiles: analyzed.parsedFiles,
      architectureSignals: analyzed.architectureSignals,
      crossLanguageLinks: analyzed.crossLanguageLinks,
    });

    // POST HTTP verb in CSRF query must NOT pull Post model or PostCard
    const csrfCtx = await retrieveRepositoryContext(
      session,
      'POST requests fail with 403 CSRF verification failed',
      { precisionMode: true, excludeNoiseFiles: true, maxExcerptFiles: 8 }
    );
    const csrfFiles = csrfCtx.sourceExcerpts.map((e) => e.filePath);
    assert.ok(csrfFiles.includes('frontend/src/server/fetchCsrfToken.ts'));
    assert.ok(!csrfFiles.some((f) => f.includes('models/post.py')));
    assert.ok(!csrfFiles.some((f) => f.includes('PostCard.tsx')));

    // Domain query about "Post model" MUST still retrieve post.py & PostCard
    const postCtx = await retrieveRepositoryContext(
      session,
      'Post model fails to save title',
      { precisionMode: true, excludeNoiseFiles: true, maxExcerptFiles: 8 }
    );
    const postFiles = postCtx.sourceExcerpts.map((e) => e.filePath);
    assert.ok(postFiles.includes('backend/src/apps/owasp/models/post.py'));

    // Search investigation must NOT include unrelated CreateModule execution path
    const searchInv = await investigateRepositoryBug(
      session,
      { description: 'Search query parsing returns wrong results on backend' },
      { geminiDeps: { apiKey: null, model: 'gemini-3.5-flash-lite' } }
    );
    assert.ok(
      !searchInv.executionPaths.some((p) =>
        (p.steps || []).some((s) => String(s.filePath || '').includes('moduleMutations.ts'))
      )
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Stage 1B.10C.3: live-wording domain mismatch LOW, evidence vs diagnosis confidence, and routing-only path isolation', async () => {
  const { calibrateInvestigationConfidenceWithReason } = await import(
    '../src/services/codeInvestigationService.js'
  );

  // 1. Reproduce exact live Gemini wording for ZzzQuantumBlockchainLedger
  const liveMismatch = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary:
      "An investigation into 'ZzzQuantumBlockchainLedger settlement timeout' reveals that the repository contains only a basic Python project configuration (invoice-calc) with no implementation code or references to quantum blockchain or settlement components.",
    evidence: [{ filePath: 'pyproject.toml', lineStart: 1, lineEnd: 4 }],
    potentialCauses: [
      {
        title: 'Unrelated or fictitious component in report',
        kind: 'fact',
        filePath: 'pyproject.toml',
        lineStart: 1,
        lineEnd: 1,
      },
    ],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 2, pendingFiles: 0 } } },
  });
  assert.equal(liveMismatch.confidence, 'low');
  assert.equal(liveMismatch.diagnosisConfidence, 'low');
  assert.equal(liveMismatch.rule, 'domain_mismatch_no_diagnostic_evidence');

  // 2. Genuine well-covered absence question (no domain mismatch phrasing) -> MEDIUM
  const genuineAbsence = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary: 'No payment gateway integration was found in this repository.',
    evidence: [],
    potentialCauses: [],
    matchedFrames: [],
    executionPaths: [],
    context: { repository: { summary: { analyzedFiles: 50, pendingFiles: 0 } } },
  });
  assert.equal(genuineAbsence.confidence, 'medium');
  assert.equal(genuineAbsence.rule, 'negative_claim_full_coverage');

  // 3. observed_fact_with_execution_path: evidenceConfidence='high', diagnosisConfidence='medium'
  const factOnly = calibrateInvestigationConfidenceWithReason({
    requestedConfidence: 'high',
    summary: 'CreateItem maps to create_item which checks IsAuthenticated.',
    evidence: [
      { filePath: 'frontend/src/ops.ts', lineStart: 1, lineEnd: 3 },
      { filePath: 'backend/src/mutations.py', lineStart: 10, lineEnd: 20 },
    ],
    potentialCauses: [
      {
        title: 'Mutation requires authentication',
        kind: 'fact',
        filePath: 'backend/src/mutations.py',
        lineStart: 12,
        lineEnd: 14,
      },
    ],
    matchedFrames: [],
    executionPaths: [{ kind: 'cross_language', steps: [{}, {}] }],
    context: { repository: { summary: { analyzedFiles: 10, pendingFiles: 0 } } },
  });
  assert.equal(factOnly.rule, 'observed_fact_with_execution_path');
  assert.equal(factOnly.evidenceConfidence, 'high');
  assert.equal(factOnly.diagnosisConfidence, 'medium');
  assert.equal(factOnly.confidence, 'medium');
});
