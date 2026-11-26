import crypto from 'node:crypto';
import { traceRepositoryDataFlow } from './dataFlowTracingService.js';

const MAX_IMPACT_DEPTH = 6;
const MAX_AFFECTED_NODES = 120;

const AUTH_PATTERN = /(auth|login|logout|token|jwt|session|password|credential|permission|rbac|oauth)/i;
const DB_PATTERN = /(model|schema|mongoose|prisma|sequelize|knex|query|database|db|repository)/i;

export class TargetResolutionError extends Error {
  constructor(message, code, statusCode = 400, extra = {}) {
    super(message);
    this.name = 'TargetResolutionError';
    this.code = code;
    this.statusCode = statusCode;
    Object.assign(this, extra);
  }
}

/**
 * Resolves a user-specified file or symbol target against the analyzed knowledge graph.
 * Returns { ambiguous: true, candidates } if multiple symbols/files match without guessing.
 */
export function resolveImpactTarget(graph, targetInput) {
  const rawType = targetInput?.type || 'auto';
  const rawValue = typeof targetInput?.value === 'string' ? targetInput.value.trim() : '';

  if (!rawValue) {
    throw new TargetResolutionError('Target value is required.', 'INVALID_IMPACT_TARGET', 400);
  }

  const nodes = graph?.nodes || [];
  const fileNodes = nodes.filter((n) => n.type === 'file');
  const symbolNodes = nodes.filter((n) =>
    n.type === 'function' || n.type === 'class' || n.type === 'component'
  );

  // Clean natural-language wrappers like "Analyze changes to authService.js"
  const cleaned = rawValue
    .replace(/^(analyze\s+changes\s+to|what\s+depends\s+on|what\s+could\s+break\s+if\s+i\s+(change|modify))\s+/i, '')
    .replace(/[?`"']/g, '')
    .trim();

  if (rawType === 'file' || (rawType === 'auto' && /\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(cleaned))) {
    const normalized = cleaned.replace(/\\/g, '/').replace(/^\.\//, '');
    const exact = fileNodes.find((n) => n.relativePath === normalized);
    if (exact) {
      return { ambiguous: false, targetNode: exact, ownerFileNode: exact };
    }

    const suffixMatches = fileNodes.filter(
      (n) => n.relativePath === normalized || n.relativePath.endsWith(`/${normalized}`)
    );

    if (suffixMatches.length === 1) {
      return {
        ambiguous: false,
        targetNode: suffixMatches[0],
        ownerFileNode: suffixMatches[0],
      };
    }

    if (suffixMatches.length > 1) {
      return {
        ambiguous: true,
        candidates: suffixMatches.map((n) => ({
          id: n.id,
          type: n.type,
          label: n.label,
          relativePath: n.relativePath,
          startLine: n.startLine,
        })),
      };
    }

    if (rawType === 'file') {
      throw new TargetResolutionError(
        `Target file "${cleaned}" was not found in the analyzed repository.`,
        'TARGET_NOT_FOUND',
        404
      );
    }
  }

  // Symbol lookup (function, class, component)
  const symbolMatches = symbolNodes.filter(
    (n) => n.label === cleaned || n.label.toLowerCase() === cleaned.toLowerCase()
  );

  if (symbolMatches.length === 1) {
    const sym = symbolMatches[0];
    const ownerFile = fileNodes.find((f) => f.relativePath === sym.relativePath) || null;
    return { ambiguous: false, targetNode: sym, ownerFileNode: ownerFile };
  }

  if (symbolMatches.length > 1) {
    return {
      ambiguous: true,
      candidates: symbolMatches.map((n) => ({
        id: n.id,
        type: n.type,
        label: n.label,
        relativePath: n.relativePath,
        startLine: n.startLine,
      })),
    };
  }

  // Fallback for auto mode: try file basename without extension
  if (rawType === 'auto') {
    const fileMatches = fileNodes.filter(
      (n) => n.label.toLowerCase().startsWith(`${cleaned.toLowerCase()}.`)
    );
    if (fileMatches.length === 1) {
      return {
        ambiguous: false,
        targetNode: fileMatches[0],
        ownerFileNode: fileMatches[0],
      };
    }
    if (fileMatches.length > 1) {
      return {
        ambiguous: true,
        candidates: fileMatches.map((n) => ({
          id: n.id,
          type: n.type,
          label: n.label,
          relativePath: n.relativePath,
          startLine: n.startLine,
        })),
      };
    }
  }

  throw new TargetResolutionError(
    `Target "${cleaned}" was not found in the analyzed repository.`,
    'TARGET_NOT_FOUND',
    404
  );
}

/**
 * Transparent, explainable risk scoring model (0-100).
 * Formula:
 * - Direct dependents: min(directCount * 8, 24)
 * - Indirect dependents: min(indirectCount * 4, 20)
 * - Public/exported surface affected: +10
 * - API routes affected: min(routeCount * 10, 20)
 * - Auth/security logic involved: +15
 * - Database operations involved: +15
 * - Multiple frontend components affected (>= 2): +10
 * - Unresolved dependencies present: +6
 */
function assessImpactRisk({
  targetNode,
  ownerFileNode,
  directDependents,
  indirectDependents,
  affectedRoutes,
  affectedComponents,
  relatedTraces,
  unresolvedDependencies,
}) {
  const factors = [];
  let score = 0;

  if (directDependents.length > 0) {
    const pts = Math.min(directDependents.length * 8, 24);
    score += pts;
    factors.push({
      name: 'Direct Dependents',
      points: pts,
      evidence: `${directDependents.length} module(s) or symbol(s) directly depend on this target.`,
    });
  }

  if (indirectDependents.length > 0) {
    const pts = Math.min(indirectDependents.length * 4, 20);
    score += pts;
    factors.push({
      name: 'Transitive Dependents',
      points: pts,
      evidence: `${indirectDependents.length} downstream module(s) are transitively reachable.`,
    });
  }

  const hasPublicExports =
    Boolean(targetNode.metadata?.isExported) ||
    (ownerFileNode?.metadata?.exports?.length || 0) > 0;
  if (hasPublicExports) {
    score += 10;
    factors.push({
      name: 'Public Exports Affected',
      points: 10,
      evidence: `Target exposes exported symbols consumed by other modules.`,
    });
  }

  if (affectedRoutes.length > 0) {
    const pts = Math.min(affectedRoutes.length * 10, 20);
    score += pts;
    factors.push({
      name: 'API Contract Surface',
      points: pts,
      evidence: `${affectedRoutes.length} API route(s) are connected to this target.`,
    });
  }

  const combinedText = [
    targetNode.relativePath,
    targetNode.label,
    ...directDependents.map((d) => `${d.relativePath} ${d.label}`),
    ...affectedRoutes.map((r) => r.label),
  ].join(' ');

  if (AUTH_PATTERN.test(combinedText)) {
    score += 15;
    factors.push({
      name: 'Authentication / Security Logic',
      points: 15,
      evidence: 'Target or affected path involves authentication, session, or token handling.',
    });
  }

  const hasDbInTrace = relatedTraces.some((t) => t.relatedDatabaseOperations.length > 0);
  if (hasDbInTrace || DB_PATTERN.test(combinedText)) {
    score += 15;
    factors.push({
      name: 'Database / Persistence Layer',
      points: 15,
      evidence: hasDbInTrace
        ? 'Related data-flow traces include database operations.'
        : 'Target or dependents reference database/model layer symbols.',
    });
  }

  if (affectedComponents.length >= 2) {
    score += 10;
    factors.push({
      name: 'Multiple Frontend Consumers',
      points: 10,
      evidence: `${affectedComponents.length} frontend components may be affected.`,
    });
  }

  if (unresolvedDependencies.length > 0) {
    score += 6;
    factors.push({
      name: 'Unresolved Dependencies',
      points: 6,
      evidence: `${unresolvedDependencies.length} unresolved import(s) introduce static analysis uncertainty.`,
    });
  }

  score = Math.min(score, 100);

  let level = 'LOW';
  if (score >= 75) level = 'CRITICAL';
  else if (score >= 50) level = 'HIGH';
  else if (score >= 25) level = 'MEDIUM';

  const uncertainty = [
    'Risk is estimated from static AST and dependency analysis, not runtime execution.',
  ];
  if (unresolvedDependencies.length > 0) {
    uncertainty.push(
      `${unresolvedDependencies.length} unresolved import(s) could hide additional downstream consumers.`
    );
  }
  if (relatedTraces.length === 0) {
    uncertainty.push('No end-to-end data-flow trace was matched for this target.');
  }

  return {
    level,
    score,
    maxScore: 100,
    formula:
      'min(direct*8,24) + min(indirect*4,20) + exports(10) + min(routes*10,20) + auth(15) + db(15) + multiUI(10) + unresolved(6)',
    factors,
    uncertainty,
  };
}

function buildDeterministicPlan({
  targetNode,
  ownerFileNode,
  directDependents,
  indirectDependents,
  affectedRoutes,
  affectedComponents,
  relatedTraces,
  discoveredFiles,
}) {
  const existingTestFiles = (discoveredFiles || [])
    .filter((f) => /\.(test|spec)\.(js|jsx|ts|tsx)$/i.test(f.relativePath))
    .map((f) => f.relativePath);

  const requiredChanges = [
    {
      filePath: targetNode.relativePath || ownerFileNode?.relativePath,
      symbol: targetNode.label,
      priority: 'required',
      reason: 'Primary target selected for modification.',
      suggestedChange: `Implement intended update in ${targetNode.label} while auditing exported signatures and return shapes.`,
      dependenciesToPreserve: directDependents.slice(0, 5).map((d) => d.relativePath || d.label),
      compatibilityConcerns:
        directDependents.length > 0
          ? `Signature or behavior changes will directly impact ${directDependents.length} dependent(s).`
          : 'No direct internal dependents detected; verify external callers if exported.',
      recommendedTests: ['Unit tests covering modified behavior and edge cases.'],
    },
  ];

  const recommendedChanges = directDependents
    .filter((d) => d.relativePath && d.relativePath !== targetNode.relativePath)
    .slice(0, 8)
    .map((dep) => ({
      filePath: dep.relativePath,
      symbol: dep.label,
      priority: 'recommended',
      reason: `Directly depends on target via ${dep.relationshipType} (${dep.evidence}).`,
      suggestedChange: `Verify call sites and imports in ${dep.relativePath} (line ${dep.line || dep.startLine || 1}) remain compatible.`,
      dependenciesToPreserve: [targetNode.label],
      compatibilityConcerns:
        dep.type === 'api_route'
          ? 'Route handler contract or HTTP response shape may change.'
          : 'Caller expectations on arguments or return values may be affected.',
      recommendedTests:
        dep.type === 'api_route'
          ? [`API integration test for ${dep.label}`]
          : [`Integration test verifying ${dep.label} with updated ${targetNode.label}`],
    }));

  const optionalImprovements = indirectDependents
    .filter((d) => d.relativePath)
    .slice(0, 5)
    .map((dep) => ({
      filePath: dep.relativePath,
      symbol: dep.label,
      priority: 'optional',
      reason: `Transitively affected at depth ${dep.depth} via ${dep.dependencyPath.join(' -> ')}.`,
      suggestedChange: `Review downstream behavior in ${dep.relativePath} for regression safety.`,
      dependenciesToPreserve: dep.dependencyPath,
      compatibilityConcerns: 'Indirect behavioral side effects.',
      recommendedTests: ['Regression smoke test'],
    }));

  // Testing recommendations tied to affected functionality
  const testingRecommendations = [
    {
      category: 'Unit Tests',
      protects: `${targetNode.label} in ${targetNode.relativePath}`,
      recommendation: `Add or update unit tests for ${targetNode.label} covering normal, boundary, and error paths.`,
    },
  ];

  if (directDependents.length > 0) {
    testingRecommendations.push({
      category: 'Integration Tests',
      protects: `${directDependents.length} direct dependent module(s)`,
      recommendation: `Verify integration between ${targetNode.label} and direct consumers (${directDependents
        .slice(0, 3)
        .map((d) => d.label)
        .join(', ')}).`,
    });
  }

  if (affectedRoutes.length > 0) {
    testingRecommendations.push({
      category: 'API Tests',
      protects: `Express routes: ${affectedRoutes.map((r) => r.label).join(', ')}`,
      recommendation: `Test HTTP status codes, request validation, and response payloads for affected endpoints.`,
    });
  }

  if (affectedComponents.length > 0) {
    testingRecommendations.push({
      category: 'Frontend Component Tests',
      protects: `UI components: ${affectedComponents.map((c) => c.label).join(', ')}`,
      recommendation: `Verify component rendering, event handlers, and error states for affected UI views.`,
    });
  }

  if (AUTH_PATTERN.test(`${targetNode.relativePath} ${targetNode.label}`)) {
    testingRecommendations.push({
      category: 'Authentication & Authorization Tests',
      protects: 'Auth/session security boundaries',
      recommendation: 'Verify invalid credentials, expired tokens, and unauthorized access remain rejected.',
    });
  }

  if (relatedTraces.some((t) => t.relatedDatabaseOperations.length > 0)) {
    testingRecommendations.push({
      category: 'Database Tests',
      protects: 'Persistence queries and model contracts',
      recommendation: 'Verify database read/write queries and schema assumptions against test fixtures.',
    });
  }

  return {
    implementationPlan: {
      requiredChanges,
      recommendedChanges,
      optionalImprovements,
    },
    testingRecommendations,
    existingTestsFound: existingTestFiles,
  };
}

/**
 * Runs deterministic static change-impact analysis on an analyzed repository session.
 */
export function analyzeChangeImpact(session, targetInput) {
  const graph = session.graph;
  if (!graph) {
    throw new TargetResolutionError(
      'Repository must be analyzed before running impact analysis.',
      'ANALYSIS_NOT_READY',
      409
    );
  }

  const resolution = resolveImpactTarget(graph, targetInput);
  if (resolution.ambiguous) {
    return {
      disambiguationRequired: true,
      candidates: resolution.candidates,
    };
  }

  const { targetNode, ownerFileNode } = resolution;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges = graph.edges || [];

  // Build reverse dependency adjacency: targetId -> [{ dependentNode, edge }]
  // And forward route/component associations for files
  const reverseAdj = new Map();
  const addReverse = (key, entry) => {
    if (!reverseAdj.has(key)) reverseAdj.set(key, []);
    reverseAdj.get(key).push(entry);
  };

  for (const edge of edges) {
    if (
      edge.type === 'IMPORTS' ||
      edge.type === 'CALLS' ||
      edge.type === 'RENDERS_COMPONENT'
    ) {
      const dependent = nodeById.get(edge.source);
      if (dependent) {
        addReverse(edge.target, { dependent, edge });
      }
    } else if (edge.type === 'HANDLES_ROUTE') {
      // Modifying a file directly affects the routes it handles
      const routeNode = nodeById.get(edge.target);
      if (routeNode) {
        addReverse(edge.source, { dependent: routeNode, edge });
      }
    }
  }

  // Seed BFS from targetNode AND ownerFileNode (if target is a symbol inside a file)
  const queue = [];
  const visited = new Set([targetNode.id]);
  const seedIds = [targetNode.id];
  if (ownerFileNode && ownerFileNode.id !== targetNode.id) {
    seedIds.push(ownerFileNode.id);
    visited.add(ownerFileNode.id);
  }

  for (const seedId of seedIds) {
    const neighbors = reverseAdj.get(seedId) || [];
    for (const { dependent, edge } of neighbors) {
      if (visited.has(dependent.id)) continue;
      visited.add(dependent.id);
      queue.push({
        node: dependent,
        edge,
        depth: 1,
        dependencyPath: [targetNode.label, dependent.relativePath || dependent.label],
      });
    }
  }

  const directDependents = [];
  const indirectDependents = [];
  const evidenceList = [];

  while (queue.length > 0 && directDependents.length + indirectDependents.length < MAX_AFFECTED_NODES) {
    const current = queue.shift();
    const record = {
      id: current.node.id,
      type: current.node.type,
      label: current.node.label,
      relativePath: current.node.relativePath,
      startLine: current.node.startLine,
      endLine: current.node.endLine,
      relationshipType: current.edge.type,
      evidence: current.edge.evidence,
      line: current.edge.line,
      depth: current.depth,
      dependencyPath: current.dependencyPath,
    };

    if (current.depth === 1) {
      directDependents.push(record);
    } else {
      indirectDependents.push(record);
    }

    evidenceList.push({
      source: current.node.relativePath || current.node.label,
      target: targetNode.relativePath || targetNode.label,
      relationship: current.edge.type,
      line: current.edge.line,
      evidence: current.edge.evidence,
      impactDepth: current.depth,
    });

    if (current.depth < MAX_IMPACT_DEPTH) {
      const nextNeighbors = reverseAdj.get(current.node.id) || [];
      for (const { dependent, edge } of nextNeighbors) {
        if (visited.has(dependent.id)) continue;
        visited.add(dependent.id);
        queue.push({
          node: dependent,
          edge,
          depth: current.depth + 1,
          dependencyPath: [
            ...current.dependencyPath,
            dependent.relativePath || dependent.label,
          ],
        });
      }
    }
  }

  const allAffected = [...directDependents, ...indirectDependents];
  const affectedRoutes = allAffected.filter((d) => d.type === 'api_route');
  const affectedComponents = allAffected.filter((d) => d.type === 'component');

  // Related data flows: run tracer on target + check existing session traces
  const traceCandidate = traceRepositoryDataFlow(session, targetNode.label);
  const allTraces = [traceCandidate, ...Array.from(session.traces?.values() || [])];
  const seenTraceIds = new Set();
  const relatedTraces = [];

  const targetRelPath = targetNode.relativePath || ownerFileNode?.relativePath;

  for (const tr of allTraces) {
    if (!tr || seenTraceIds.has(tr.traceId)) continue;
    for (const pathObj of tr.paths || []) {
      const matchesTarget = pathObj.steps.some(
        (s) => s.filePath === targetRelPath || s.symbolName === targetNode.label
      );
      if (!matchesTarget) continue;

      seenTraceIds.add(tr.traceId);
      const first = pathObj.steps[0];
      const last = pathObj.steps[pathObj.steps.length - 1];
      relatedTraces.push({
        traceId: tr.traceId,
        entryPoint: first ? `${first.symbolName} (${first.filePath}:${first.startLine})` : null,
        targetSymbol: targetNode.label,
        exitPoint: last ? `${last.symbolName} (${last.filePath}:${last.startLine})` : null,
        affectedComponents: pathObj.steps
          .filter((s) => s.operationType === 'component')
          .map((s) => ({ symbol: s.symbolName, filePath: s.filePath, line: s.startLine })),
        relatedRoutes: pathObj.steps
          .filter((s) => s.operationType === 'api_route')
          .map((s) => ({ symbol: s.symbolName, filePath: s.filePath, line: s.startLine })),
        relatedControllersAndServices: pathObj.steps
          .filter((s) => s.operationType === 'controller' || s.operationType === 'service')
          .map((s) => ({ symbol: s.symbolName, filePath: s.filePath, line: s.startLine })),
        relatedDatabaseOperations: pathObj.steps
          .filter((s) => s.operationType === 'database_operation')
          .map((s) => ({ symbol: s.symbolName, filePath: s.filePath, line: s.startLine })),
        steps: pathObj.steps,
      });
      break;
    }
  }

  const affectedPathSet = new Set([
    targetRelPath,
    ...allAffected.map((d) => d.relativePath).filter(Boolean),
  ]);
  const unresolvedDependencies = (session.analysis?.unresolvedDependencies || []).filter((u) =>
    affectedPathSet.has(u.sourcePath)
  );

  const riskAssessment = assessImpactRisk({
    targetNode,
    ownerFileNode,
    directDependents,
    indirectDependents,
    affectedRoutes,
    affectedComponents,
    relatedTraces,
    unresolvedDependencies,
  });

  const { implementationPlan, testingRecommendations, existingTestsFound } =
    buildDeterministicPlan({
      targetNode,
      ownerFileNode,
      directDependents,
      indirectDependents,
      affectedRoutes,
      affectedComponents,
      relatedTraces,
      discoveredFiles: session.discovery?.files || [],
    });

  return {
    disambiguationRequired: false,
    analysisId: crypto.randomUUID(),
    repositoryId: session.id,
    createdAt: new Date().toISOString(),
    target: {
      id: targetNode.id,
      type: targetNode.type,
      label: targetNode.label,
      relativePath: targetNode.relativePath,
      startLine: targetNode.startLine,
      endLine: targetNode.endLine,
    },
    directDependents,
    indirectDependents,
    affectedRoutes,
    affectedComponents,
    relatedTraces,
    riskAssessment,
    evidence: evidenceList,
    unresolvedDependencies,
    implementationPlan,
    testingRecommendations,
    existingTestsFound,
    limitations: riskAssessment.uncertainty,
  };
}
