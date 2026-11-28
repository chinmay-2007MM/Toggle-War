import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_EXCERPT_FILES = 5;
const MAX_LINES_PER_EXCERPT = 75;
const MAX_TOTAL_EXCERPT_CHARS = 12000;
const MAX_GRAPH_NODES = 28;
const MAX_GRAPH_EDGES = 36;
const MAX_FILE_READ_BYTES = 256 * 1024;

const STOP_WORDS = new Set([
  'the',
  'is',
  'in',
  'at',
  'of',
  'on',
  'to',
  'a',
  'an',
  'and',
  'or',
  'for',
  'with',
  'how',
  'what',
  'where',
  'which',
  'who',
  'why',
  'when',
  'does',
  'do',
  'this',
  'that',
  'it',
  'from',
  'are',
  'be',
  'can',
  'you',
  'explain',
  'tell',
  'me',
  'about',
  'show',
  'repo',
  'repository',
  'code',
  'file',
  'files',
]);

const ARCHITECTURAL_KEYWORDS = new Set([
  'architecture',
  'overview',
  'structure',
  'summary',
  'stack',
  'organized',
  'modules',
  'layers',
  'entrypoints',
]);

const SENSITIVE_PATH_PATTERNS = [
  /(^|\/)\.env(\.|$)/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)node_modules(\/|$)/i,
  /(^|\/)(dist|build|coverage)(\/|$)/i,
  /(^|\/)(credentials|secrets?|private)(\/|\.|_|-|$)/i,
  /\.(pem|key|p12|pfx|crt|cer|der|env|bak)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svg',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.zip',
  '.tar',
  '.gz',
  '.pdf',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.mp4',
  '.mp3',
  '.webm',
]);

export function isExcludedContextPath(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return true;
  const normalized = relativePath.replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('..')) return true;

  for (const pattern of SENSITIVE_PATH_PATTERNS) {
    if (pattern.test(normalized)) {
      return true;
    }
  }

  const ext = path.posix.extname(normalized).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }

  return false;
}

const TOKEN_SYNONYMS = {
  authentication: ['auth', 'login', 'session'],
  authenticate: ['auth', 'login'],
  authorization: ['auth', 'permission', 'role'],
  database: ['db', 'model', 'schema'],
  configuration: ['config'],
  dependencies: ['depend', 'import'],
  dependency: ['depend', 'import'],
};

function tokenizeQuestion(question) {
  const raw = String(question || '').toLowerCase();
  const baseTokens = raw
    .split(/[^a-z0-9_./-]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expanded = new Set(baseTokens);
  for (const t of baseTokens) {
    if (TOKEN_SYNONYMS[t]) {
      for (const syn of TOKEN_SYNONYMS[t]) expanded.add(syn);
    }
    if (t.length >= 5 && t.endsWith('s')) {
      expanded.add(t.slice(0, -1));
    }
  }

  return Array.from(expanded);
}

function isArchitecturalQuery(tokens) {
  return tokens.some((t) => ARCHITECTURAL_KEYWORDS.has(t));
}

function scoreText(text, tokens) {
  if (!text || tokens.length === 0) return 0;
  const lower = String(text).toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (lower === token) {
      score += 6;
    } else if (lower.includes(token)) {
      score += 3;
    }
  }
  return score;
}

async function readSafeSourceExcerpt(session, relativePath, focusLineRanges = []) {
  if (isExcludedContextPath(relativePath) || !session?.tempDir) {
    return null;
  }

  const rootResolved = path.resolve(session.tempDir);
  const fullPath = path.resolve(rootResolved, relativePath);
  if (!fullPath.startsWith(rootResolved + path.sep) && fullPath !== rootResolved) {
    return null;
  }

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile() || stat.size > MAX_FILE_READ_BYTES) {
      return null;
    }

    const content = await fs.readFile(fullPath, 'utf8');
    if (content.includes('\u0000')) {
      return null;
    }

    const allLines = content.split(/\r?\n/);
    if (allLines.length === 0) return null;

    let lineStart = 1;
    let lineEnd = Math.min(allLines.length, MAX_LINES_PER_EXCERPT);

    if (focusLineRanges.length > 0) {
      const sorted = [...focusLineRanges].sort((a, b) => a.startLine - b.startLine);
      const first = sorted[0];
      lineStart = Math.max(1, (first.startLine || 1) - 10);
      lineEnd = Math.min(allLines.length, lineStart + MAX_LINES_PER_EXCERPT - 1);
    }

    const numberedLines = [];
    for (let i = lineStart; i <= lineEnd; i += 1) {
      numberedLines.push(`${i}: ${allLines[i - 1]}`);
    }

    return {
      filePath: relativePath,
      lineStart,
      lineEnd,
      totalLines: allLines.length,
      content: numberedLines.join('\n'),
    };
  } catch {
    return null;
  }
}

/**
 * Retrieves focused, evidence-only context from an analyzed repository session
 * for a natural-language user question. Never includes .env or secret files.
 */
export async function retrieveRepositoryContext(session, question) {
  const tokens = tokenizeQuestion(question);
  const broadArchitecture = isArchitecturalQuery(tokens);

  const graphNodes = Array.isArray(session?.graph?.nodes) ? session.graph.nodes : [];
  const graphEdges = Array.isArray(session?.graph?.edges) ? session.graph.edges : [];
  const parsedFiles = Array.isArray(session?.parsedFiles) ? session.parsedFiles : [];
  const discoveredFiles = Array.isArray(session?.discovery?.files) ? session.discovery.files : [];

  const safeDiscoveredPaths = discoveredFiles
    .map((f) => f.relativePath)
    .filter((p) => !isExcludedContextPath(p))
    .slice(0, 60);

  // 1. Score graph nodes against question tokens
  const scoredNodes = graphNodes
    .filter((node) => node.type !== 'repository' && !isExcludedContextPath(node.relativePath || 'safe'))
    .map((node) => {
      let score =
        scoreText(node.label, tokens) * 2 +
        scoreText(node.relativePath, tokens) * 2 +
        scoreText(node.metadata?.method, tokens) +
        scoreText(node.metadata?.path, tokens);

      if (broadArchitecture) {
        if (node.type === 'route') score += 4;
        else if (node.type === 'file') score += 2;
        else if (node.type === 'component') score += 2;
      }

      return { node, score };
    })
    .filter((item) => item.score > 0 || broadArchitecture)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_GRAPH_NODES);

  const selectedNodes = scoredNodes.map((item) => ({
    id: item.node.id,
    type: item.node.type,
    label: item.node.label,
    relativePath: item.node.relativePath || null,
    startLine: item.node.startLine ?? null,
    endLine: item.node.endLine ?? null,
    metadata: item.node.metadata || {},
  }));

  const selectedNodeIds = new Set(selectedNodes.map((n) => n.id));
  const selectedFilePaths = new Set(
    selectedNodes.map((n) => n.relativePath).filter((p) => p && !isExcludedContextPath(p))
  );

  // 2. Retrieve edges connected to selected nodes (both incoming dependents and outgoing dependencies)
  const selectedEdges = graphEdges
    .filter((edge) => selectedNodeIds.has(edge.source) || selectedNodeIds.has(edge.target))
    .slice(0, MAX_GRAPH_EDGES)
    .map((edge) => ({
      type: edge.type,
      source: edge.source,
      target: edge.target,
      label: edge.label || edge.type,
      evidence: edge.evidence || null,
    }));

  // 3. Reuse matching existing data-flow traces
  const allTraces = session?.traces ? Array.from(session.traces.values()) : [];
  const matchingTraces = allTraces
    .map((trace) => {
      const traceText = [
        trace.query,
        trace.summary,
        JSON.stringify(trace.paths || []),
      ].join(' ');
      return { trace, score: scoreText(traceText, tokens) + (broadArchitecture ? 1 : 0) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ trace }) => ({
      traceId: trace.traceId,
      query: trace.query,
      status: trace.status,
      paths: (trace.paths || []).slice(0, 3),
      unresolvedSteps: trace.unresolvedSteps || [],
    }));

  // 4. Reuse matching existing change-impact analyses
  const allImpacts = session?.impactAnalyses ? Array.from(session.impactAnalyses.values()) : [];
  const matchingImpacts = allImpacts
    .map((impact) => {
      const impactText = [
        impact.target?.label,
        impact.target?.relativePath,
        (impact.affectedRoutes || []).map((r) => r.path || r.label).join(' '),
      ].join(' ');
      return { impact, score: scoreText(impactText, tokens) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ impact }) => ({
      analysisId: impact.analysisId,
      target: impact.target,
      riskLevel: impact.risk?.level || impact.riskLevel || null,
      riskScore: impact.risk?.score ?? impact.riskScore ?? null,
      directDependents: (impact.directDependents || []).slice(0, 8),
      indirectDependents: (impact.indirectDependents || []).slice(0, 8),
      affectedRoutes: (impact.affectedRoutes || []).slice(0, 8),
    }));

  // 5. Rank files for source excerpt retrieval
  const fileScoreMap = new Map();
  const focusLinesByFile = new Map();

  for (const { node, score } of scoredNodes) {
    if (node.relativePath && !isExcludedContextPath(node.relativePath)) {
      fileScoreMap.set(
        node.relativePath,
        (fileScoreMap.get(node.relativePath) || 0) + score
      );
      if (node.startLine) {
        if (!focusLinesByFile.has(node.relativePath)) {
          focusLinesByFile.set(node.relativePath, []);
        }
        focusLinesByFile.get(node.relativePath).push({
          startLine: node.startLine,
          endLine: node.endLine || node.startLine,
        });
      }
    }
  }

  for (const parsed of parsedFiles) {
    if (isExcludedContextPath(parsed.relativePath)) continue;
    const symbolNames = [
      ...(parsed.functions || []).map((f) => f.name),
      ...(parsed.classes || []).map((c) => c.name),
      ...(parsed.components || []).map((c) => c.name),
      ...(parsed.routes || []).map((r) => `${r.method} ${r.path}`),
    ].join(' ');
    const s = scoreText(parsed.relativePath, tokens) * 2 + scoreText(symbolNames, tokens);
    if (s > 0 || (broadArchitecture && fileScoreMap.size < MAX_EXCERPT_FILES)) {
      fileScoreMap.set(parsed.relativePath, (fileScoreMap.get(parsed.relativePath) || 0) + s);
    }
  }

  for (const relPath of selectedFilePaths) {
    if (!fileScoreMap.has(relPath)) {
      fileScoreMap.set(relPath, 1);
    }
  }

  const candidateFilePaths = Array.from(fileScoreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_EXCERPT_FILES)
    .map(([relPath]) => relPath);

  const sourceExcerpts = [];
  let totalChars = 0;

  for (const relPath of candidateFilePaths) {
    if (totalChars >= MAX_TOTAL_EXCERPT_CHARS) break;
    const excerpt = await readSafeSourceExcerpt(
      session,
      relPath,
      focusLinesByFile.get(relPath) || []
    );
    if (!excerpt) continue;

    if (totalChars + excerpt.content.length > MAX_TOTAL_EXCERPT_CHARS) {
      const remaining = MAX_TOTAL_EXCERPT_CHARS - totalChars;
      if (remaining < 200) break;
      excerpt.content = `${excerpt.content.slice(0, remaining)}\n... [truncated for context budget]`;
    }

    totalChars += excerpt.content.length;
    sourceExcerpts.push(excerpt);
  }

  const unresolvedDependencies = (session?.analysis?.unresolvedDependencies || [])
    .filter((u) => !isExcludedContextPath(u.sourceFile || ''))
    .slice(0, 15);

  return {
    repository: {
      id: session.id,
      name: session.name,
      source: session.source,
      summary: session.analysis || null,
      files: safeDiscoveredPaths,
    },
    tokens,
    matchedNodes: selectedNodes,
    matchedEdges: selectedEdges,
    matchingTraces,
    matchingImpacts,
    unresolvedDependencies,
    sourceExcerpts,
  };
}
