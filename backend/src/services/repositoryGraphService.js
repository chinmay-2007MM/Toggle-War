import fs from 'node:fs/promises';
import path from 'node:path';
import { createSharedAstProject } from './astParserService.js';
import {
  buildModuleResolutionContext,
  resolveImportTarget,
} from './dependencyResolverService.js';
import { resolveMountedRoutes } from './routeAnalysisService.js';
import { buildRepositoryProfile } from './repositoryProfileService.js';
import {
  discoverPythonSourceRoots,
  parsePythonSourceContent,
  resolvePythonImportTarget,
} from './pythonParserService.js';
import {
  buildCrossLanguageLinks,
  extractFileArchitectureSignals,
} from './architectureAdapters.js';

const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const PYTHON_EXTENSIONS = new Set(['.py', '.pyi']);
const YIELD_BATCH_SIZE = 25;

function yieldToEventLoop() {
  return new Promise((resolve) => setImmediate(resolve));
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Repository analysis was cancelled.');
    err.code = 'ANALYSIS_CANCELLED';
    err.statusCode = 499;
    throw err;
  }
}

/**
 * Analyzes an ingested repository session's discovered files (JS/TS + Python)
 * incrementally with optional progress callbacks and cancellation support.
 */
export async function analyzeRepositorySession(session, options = {}) {
  const { onProgress = null, signal = null } = options;
  const discoveredFiles = session.discovery?.files || [];
  const discoveredFileSet = new Set(discoveredFiles.map((f) => f.relativePath));

  const codeFiles = discoveredFiles.filter(
    (f) => JS_TS_EXTENSIONS.has(f.extension) || PYTHON_EXTENSIONS.has(f.extension)
  );
  const totalCodeFiles = codeFiles.length;

  const nodesMap = new Map();
  const edgesMap = new Map();
  const unresolvedDependencies = [];
  const failedFiles = [];
  const parsedFiles = [];
  const architectureSignals = [];

  const addNode = (node) => {
    if (!nodesMap.has(node.id)) {
      nodesMap.set(node.id, node);
    }
  };

  const addEdge = (edge) => {
    if (!edgesMap.has(edge.id)) {
      edgesMap.set(edge.id, edge);
    }
  };

  const reportProgress = (phase, analyzedCount, extra = {}) => {
    if (typeof onProgress === 'function') {
      onProgress({
        phase,
        totalCodeFiles,
        analyzedFiles: analyzedCount,
        pendingFiles: Math.max(0, totalCodeFiles - analyzedCount),
        failedFiles: failedFiles.length,
        percent:
          totalCodeFiles > 0
            ? Math.min(100, Math.round((analyzedCount / totalCodeFiles) * 100))
            : 100,
        ...extra,
      });
    }
  };

  // Root repository node
  const repoNodeId = `repo:${session.id}`;
  addNode({
    id: repoNodeId,
    type: 'repository',
    label: session.name,
    relativePath: '',
    startLine: null,
    endLine: null,
    metadata: { source: session.source },
  });

  // Parse all discovered JS/TS and Python files incrementally
  const sharedAst = createSharedAstProject();
  let analyzedFilesCount = 0;
  let jsTsAnalyzedCount = 0;
  let pythonAnalyzedCount = 0;

  reportProgress('parsing', 0);

  for (let idx = 0; idx < codeFiles.length; idx += 1) {
    throwIfAborted(signal);
    const fileInfo = codeFiles[idx];
    const fullPath = path.join(session.tempDir, fileInfo.relativePath);
    let content;
    try {
      content = await fs.readFile(fullPath, 'utf8');
    } catch (err) {
      failedFiles.push({
        relativePath: fileInfo.relativePath,
        error: err?.message || 'Unable to read file',
      });
      continue;
    }

    const isPython = PYTHON_EXTENSIONS.has(fileInfo.extension);
    const parsed = isPython
      ? parsePythonSourceContent(fileInfo.relativePath, content, fileInfo.extension)
      : sharedAst.parseSource(fileInfo.relativePath, content, fileInfo.extension);

    if (!parsed.ok) {
      failedFiles.push({
        relativePath: fileInfo.relativePath,
        error: parsed.error,
      });
      continue;
    }

    analyzedFilesCount += 1;
    if (isPython) pythonAnalyzedCount += 1;
    else jsTsAnalyzedCount += 1;
    parsedFiles.push(parsed);

    const fileSignals = extractFileArchitectureSignals(fileInfo, content, parsed);
    if (fileSignals.length > 0) {
      architectureSignals.push(...fileSignals);
    }

    if ((idx + 1) % YIELD_BATCH_SIZE === 0) {
      reportProgress('parsing', idx + 1);
      await yieldToEventLoop();
    }
  }

  throwIfAborted(signal);
  reportProgress('profiling', totalCodeFiles);

  // Build profile and module-resolution context once per analysis
  let profile = null;
  try {
    profile = await buildRepositoryProfile(session, { parsedFiles });
  } catch {
    profile = null;
  }

  throwIfAborted(signal);
  reportProgress('building_graph', totalCodeFiles);

  const jsTsParsedFiles = parsedFiles.filter((pf) => !PYTHON_EXTENSIONS.has(pf.extension));
  const resolutionContext = await buildModuleResolutionContext({
    rootDir: session.tempDir,
    discoveredFileSet,
    profile,
  });

  // Resolve mounted Express routes across JS/TS files once
  const mountedRoutesByFile = new Map();
  for (const route of resolveMountedRoutes(jsTsParsedFiles, discoveredFileSet, resolutionContext)) {
    if (!mountedRoutesByFile.has(route.relativePath)) {
      mountedRoutesByFile.set(route.relativePath, []);
    }
    mountedRoutesByFile.get(route.relativePath).push(route);
  }

  // Discover Python source roots once per analysis for accurate internal import resolution
  const pythonSourceRoots = discoverPythonSourceRoots(discoveredFileSet);

  // Also add Django URL patterns into mountedRoutesByFile (with simple include prefix composition)
  const djangoIncludePrefixes = new Map(); // modulePath -> prefix
  for (const pf of parsedFiles) {
    if (!Array.isArray(pf.djangoUrls) || pf.djangoUrls.length === 0) continue;
    for (const u of pf.djangoUrls) {
      if (u.includeTarget) {
        const resolvedInclude = resolvePythonImportTarget(
          pf.relativePath,
          u.includeTarget,
          discoveredFileSet,
          pythonSourceRoots
        );
        if (resolvedInclude.resolutionStatus === 'resolved' && resolvedInclude.targetPath) {
          djangoIncludePrefixes.set(
            resolvedInclude.targetPath,
            u.path.replace(/\/+$/, '')
          );
        }
      }
    }
  }
  for (const pf of parsedFiles) {
    if (!Array.isArray(pf.djangoUrls) || pf.djangoUrls.length === 0) continue;
    const prefix = djangoIncludePrefixes.get(pf.relativePath) || '';
    const list = [];
    for (const u of pf.djangoUrls) {
      if (u.includeTarget) continue;
      const localPath = u.path || '/';
      const fullPath = `${prefix}${localPath.startsWith('/') ? localPath : `/${localPath}`}`.replace(/\/+/g, '/');
      list.push({
        method: u.method || 'ANY',
        path: fullPath,
        localPath,
        prefix,
        mountChain: prefix ? [{ prefix, source: 'django_include' }] : [],
        handlerName: u.handlerName,
        objectName: 'django.urls.path',
        relativePath: pf.relativePath,
        line: u.line,
        resolutionStatus: 'resolved',
      });
    }
    if (list.length > 0) {
      mountedRoutesByFile.set(pf.relativePath, list);
    }
  }

  // Index functions & components by name for static call/render resolution
  const symbolIndex = new Map();
  for (const parsed of parsedFiles) {
    for (const fn of parsed.functions) {
      if (fn.name && fn.name !== '<anonymous>') {
        if (!symbolIndex.has(fn.name)) symbolIndex.set(fn.name, []);
        symbolIndex.get(fn.name).push({
          nodeId: `fn:${parsed.relativePath}:${fn.name}:${fn.startLine}`,
          relativePath: parsed.relativePath,
        });
      }
    }
    for (const comp of parsed.components) {
      if (!symbolIndex.has(comp.name)) symbolIndex.set(comp.name, []);
      symbolIndex.get(comp.name).push({
        nodeId: `comp:${parsed.relativePath}:${comp.name}:${comp.startLine}`,
        relativePath: parsed.relativePath,
      });
    }
  }

  let totalFunctions = 0;
  let totalClasses = 0;
  let totalComponents = 0;
  let totalRoutes = 0;
  let totalDependencies = 0;

  // Build folder, file, symbol, route, and dependency nodes/edges
  for (const parsed of parsedFiles) {
    const relPath = parsed.relativePath;
    const dirName = path.posix.dirname(relPath);
    let parentId = repoNodeId;

    if (dirName && dirName !== '.') {
      const folderId = `folder:${dirName}`;
      addNode({
        id: folderId,
        type: 'folder',
        label: dirName,
        relativePath: dirName,
        startLine: null,
        endLine: null,
      });
      addEdge({
        id: `edge:CONTAINS:${repoNodeId}->${folderId}`,
        source: repoNodeId,
        target: folderId,
        type: 'CONTAINS',
        sourcePath: dirName,
        line: null,
        evidence: 'directory_structure',
        resolutionStatus: 'resolved',
      });
      parentId = folderId;
    }

    const fileNodeId = `file:${relPath}`;
    const routes = mountedRoutesByFile.get(relPath) || [];

    addNode({
      id: fileNodeId,
      type: 'file',
      label: path.posix.basename(relPath),
      relativePath: relPath,
      startLine: 1,
      endLine: null,
      metadata: {
        extension: parsed.extension,
        functionsCount: parsed.functions.length,
        classesCount: parsed.classes.length,
        componentsCount: parsed.components.length,
        routesCount: routes.length,
        exports: parsed.exports.slice(0, 6).map((e) => e.name || e.kind),
      },
    });

    addEdge({
      id: `edge:CONTAINS:${parentId}->${fileNodeId}`,
      source: parentId,
      target: fileNodeId,
      type: 'CONTAINS',
      sourcePath: relPath,
      line: 1,
      evidence: 'file_discovery',
      resolutionStatus: 'resolved',
    });

    // Functions
    for (const fn of parsed.functions) {
      totalFunctions += 1;
      const fnId = `fn:${relPath}:${fn.name}:${fn.startLine}`;
      addNode({
        id: fnId,
        type: 'function',
        label: fn.name,
        relativePath: relPath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        metadata: {
          kind: fn.kind,
          isAsync: fn.isAsync,
          isExported: fn.isExported,
          params: fn.params,
        },
      });
      addEdge({
        id: `edge:DEFINES:${fileNodeId}->${fnId}`,
        source: fileNodeId,
        target: fnId,
        type: 'DEFINES',
        sourcePath: relPath,
        line: fn.startLine,
        evidence: 'ast_function',
        resolutionStatus: 'resolved',
      });
    }

    // Classes
    for (const cls of parsed.classes) {
      totalClasses += 1;
      const clsId = `class:${relPath}:${cls.name}:${cls.startLine}`;
      addNode({
        id: clsId,
        type: 'class',
        label: cls.name,
        relativePath: relPath,
        startLine: cls.startLine,
        endLine: cls.endLine,
        metadata: {
          isExported: cls.isExported,
          hasConstructor: cls.hasConstructor,
          methods: cls.methods.map((m) => m.name),
        },
      });
      addEdge({
        id: `edge:DEFINES:${fileNodeId}->${clsId}`,
        source: fileNodeId,
        target: clsId,
        type: 'DEFINES',
        sourcePath: relPath,
        line: cls.startLine,
        evidence: 'ast_class',
        resolutionStatus: 'resolved',
      });
    }

    // React Components
    for (const comp of parsed.components) {
      totalComponents += 1;
      const compId = `comp:${relPath}:${comp.name}:${comp.startLine}`;
      addNode({
        id: compId,
        type: 'component',
        label: comp.name,
        relativePath: relPath,
        startLine: comp.startLine,
        endLine: comp.endLine,
        metadata: { isExported: comp.isExported },
      });
      addEdge({
        id: `edge:DEFINES:${fileNodeId}->${compId}`,
        source: fileNodeId,
        target: compId,
        type: 'DEFINES',
        sourcePath: relPath,
        line: comp.startLine,
        evidence: 'ast_react_component',
        resolutionStatus: 'resolved',
      });
    }

    // API Routes
    for (const route of routes) {
      totalRoutes += 1;
      const routeLabel = route.path ? `${route.method} ${route.path}` : `${route.method} <dynamic>`;
      const routeId = `route:${relPath}:${route.method}:${route.path || 'dynamic'}:${route.line}`;
      addNode({
        id: routeId,
        type: 'api_route',
        label: routeLabel,
        relativePath: relPath,
        startLine: route.line,
        endLine: route.line,
        metadata: {
          method: route.method,
          path: route.path,
          localPath: route.localPath ?? route.path,
          mountPrefix: route.prefix || '',
          mountChain: route.mountChain || [],
          handlerName: route.handlerName,
          resolutionStatus: route.resolutionStatus,
        },
      });
      addEdge({
        id: `edge:HANDLES_ROUTE:${fileNodeId}->${routeId}`,
        source: fileNodeId,
        target: routeId,
        type: 'HANDLES_ROUTE',
        sourcePath: relPath,
        line: route.line,
        evidence: `${route.objectName}.${route.method.toLowerCase()}`,
        resolutionStatus: route.resolutionStatus,
      });
    }

    // Imports & Dependencies (JS/TS alias/baseUrl/workspace + Python module resolution)
    const resolvedLocalTargets = new Set();
    const isPythonFile = PYTHON_EXTENSIONS.has(parsed.extension);
    for (const imp of parsed.imports) {
      const resolved = isPythonFile
        ? resolvePythonImportTarget(relPath, imp.source, discoveredFileSet, pythonSourceRoots)
        : resolveImportTarget(relPath, imp.source, discoveredFileSet, resolutionContext);

      if (resolved.resolutionStatus === 'resolved') {
        totalDependencies += 1;
        resolvedLocalTargets.add(resolved.targetPath);
        const targetFileId = `file:${resolved.targetPath}`;
        addEdge({
          id: `edge:IMPORTS:${fileNodeId}->${targetFileId}:${imp.line}`,
          source: fileNodeId,
          target: targetFileId,
          type: 'IMPORTS',
          sourcePath: relPath,
          line: imp.line,
          evidence: `import "${imp.source}"`,
          resolutionEvidence: resolved.resolutionEvidence || 'relative_path',
          resolutionStatus: 'resolved',
        });
      } else if (resolved.resolutionStatus === 'external') {
        totalDependencies += 1;
        const pkgId = `pkg:${resolved.packageName}`;
        addNode({
          id: pkgId,
          type: 'external_package',
          label: resolved.packageName,
          relativePath: null,
          startLine: null,
          endLine: null,
        });
        addEdge({
          id: `edge:DEPENDS_ON:${fileNodeId}->${pkgId}:${imp.line}`,
          source: fileNodeId,
          target: pkgId,
          type: 'DEPENDS_ON',
          sourcePath: relPath,
          line: imp.line,
          evidence: `import "${imp.source}"`,
          resolutionStatus: 'external',
        });
      } else {
        unresolvedDependencies.push({
          sourcePath: relPath,
          specifier: imp.source,
          line: imp.line,
          resolutionStatus: resolved.resolutionStatus,
        });
      }
    }

    // Statically resolvable JSX component rendering edges
    for (const jsx of parsed.jsxUsages) {
      const candidates = symbolIndex.get(jsx.componentName) || [];
      const matched = candidates.find(
        (c) => c.relativePath === relPath || resolvedLocalTargets.has(c.relativePath)
      );
      if (matched) {
        addEdge({
          id: `edge:RENDERS_COMPONENT:${fileNodeId}->${matched.nodeId}:${jsx.line}`,
          source: fileNodeId,
          target: matched.nodeId,
          type: 'RENDERS_COMPONENT',
          sourcePath: relPath,
          line: jsx.line,
          evidence: `<${jsx.componentName} />`,
          resolutionStatus: 'resolved',
        });
      }
    }

    // Statically resolvable direct function calls
    for (const call of parsed.calls) {
      if (call.objectName) continue; // Only direct identifier calls to avoid false positives
      const candidates = symbolIndex.get(call.methodName) || [];
      const matched = candidates.find(
        (c) => c.relativePath === relPath || resolvedLocalTargets.has(c.relativePath)
      );
      if (matched) {
        addEdge({
          id: `edge:CALLS:${fileNodeId}->${matched.nodeId}:${call.line}`,
          source: fileNodeId,
          target: matched.nodeId,
          type: 'CALLS',
          sourcePath: relPath,
          line: call.line,
          evidence: `${call.methodName}()`,
          resolutionStatus: 'inferred',
        });
      }
    }
  }

  // Build evidence-backed cross-language links (e.g., GraphQL operation -> backend resolver)
  const crossLanguage = buildCrossLanguageLinks(architectureSignals);
  for (const link of crossLanguage.links) {
    const srcFileId = `file:${link.sourcePath}`;
    const tgtFileId = `file:${link.targetPath}`;
    if (!nodesMap.has(srcFileId) || !nodesMap.has(tgtFileId)) continue;
    addEdge({
      id: `edge:CROSS_LANGUAGE_CALLS:${srcFileId}->${tgtFileId}:${link.rootField}:${link.sourceLine}`,
      source: srcFileId,
      target: tgtFileId,
      type: 'CROSS_LANGUAGE_CALLS',
      sourcePath: link.sourcePath,
      line: link.sourceLine,
      evidence: `${link.operationType} ${link.operationName} (${link.rootField}) -> ${link.targetField}`,
      resolutionEvidence: link.provenance,
      resolutionStatus: link.resolutionStatus,
      targetPath: link.targetPath,
      targetLine: link.targetLine,
      missingLinks: link.missingLinks,
    });
  }

  const nodes = Array.from(nodesMap.values());
  const edges = Array.from(edgesMap.values());

  const graph = {
    nodes,
    edges,
  };

  const analysisStatus = failedFiles.length > 0 ? 'partial' : 'completed';

  const summary = {
    repositoryId: session.id,
    status: analysisStatus,
    totalFiles: session.discovery?.totalFiles || discoveredFiles.length,
    totalCodeFiles,
    analyzedFiles: analyzedFilesCount,
    jsTsAnalyzedFiles: jsTsAnalyzedCount,
    pythonAnalyzedFiles: pythonAnalyzedCount,
    pendingFiles: Math.max(0, totalCodeFiles - analyzedFilesCount - failedFiles.length),
    failedFiles: failedFiles.length,
    functions: totalFunctions,
    classes: totalClasses,
    components: totalComponents,
    routes: totalRoutes,
    dependencies: totalDependencies,
    nodes: nodes.length,
    edges: edges.length,
    architectureSignalCount: architectureSignals.length,
    crossLanguageEdgesCount: crossLanguage.links.length,
    crossLanguageCapabilities: crossLanguage.capabilities,
    profile,
  };

  reportProgress(analysisStatus, totalCodeFiles);

  return {
    summary,
    failedFiles,
    unresolvedDependencies,
    parsedFiles,
    architectureSignals,
    crossLanguageLinks: crossLanguage,
    profile,
    resolutionContext,
    graph,
  };
}
