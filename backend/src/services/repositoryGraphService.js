import fs from 'node:fs/promises';
import path from 'node:path';
import { createSharedAstProject } from './astParserService.js';
import {
  buildModuleResolutionContext,
  resolveImportTarget,
} from './dependencyResolverService.js';
import { resolveMountedRoutes } from './routeAnalysisService.js';
import { buildRepositoryProfile } from './repositoryProfileService.js';

const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

/**
 * Analyzes an ingested repository session's discovered files and constructs
 * the deterministic Repository Knowledge Graph (nodes, edges, unresolved deps).
 */
export async function analyzeRepositorySession(session) {
  const discoveredFiles = session.discovery?.files || [];
  const discoveredFileSet = new Set(discoveredFiles.map((f) => f.relativePath));

  const nodesMap = new Map();
  const edgesMap = new Map();
  const unresolvedDependencies = [];
  const failedFiles = [];
  const parsedFiles = [];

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

  // Parse all discovered JS/TS files using a single shared ts-morph Project
  const sharedAst = createSharedAstProject();
  let analyzedFilesCount = 0;
  for (const fileInfo of discoveredFiles) {
    if (!JS_TS_EXTENSIONS.has(fileInfo.extension)) {
      continue;
    }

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

    const parsed = sharedAst.parseSource(fileInfo.relativePath, content, fileInfo.extension);
    if (!parsed.ok) {
      failedFiles.push({
        relativePath: fileInfo.relativePath,
        error: parsed.error,
      });
      continue;
    }

    analyzedFilesCount += 1;
    parsedFiles.push(parsed);
  }

  // Build profile and module-resolution context once per analysis
  let profile = null;
  try {
    profile = await buildRepositoryProfile(session, { parsedFiles });
  } catch {
    profile = null;
  }

  const resolutionContext = await buildModuleResolutionContext({
    rootDir: session.tempDir,
    discoveredFileSet,
    profile,
  });

  // Resolve mounted Express routes across all parsed files once
  const mountedRoutesByFile = new Map();
  for (const route of resolveMountedRoutes(parsedFiles, discoveredFileSet, resolutionContext)) {
    if (!mountedRoutesByFile.has(route.relativePath)) {
      mountedRoutesByFile.set(route.relativePath, []);
    }
    mountedRoutesByFile.get(route.relativePath).push(route);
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

    // Imports & Dependencies (with alias/baseUrl/workspace resolution)
    const resolvedLocalTargets = new Set();
    for (const imp of parsed.imports) {
      const resolved = resolveImportTarget(
        relPath,
        imp.source,
        discoveredFileSet,
        resolutionContext
      );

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

  const nodes = Array.from(nodesMap.values());
  const edges = Array.from(edgesMap.values());

  const graph = {
    nodes,
    edges,
  };

  const summary = {
    repositoryId: session.id,
    totalFiles: session.discovery?.totalFiles || discoveredFiles.length,
    analyzedFiles: analyzedFilesCount,
    failedFiles: failedFiles.length,
    functions: totalFunctions,
    classes: totalClasses,
    components: totalComponents,
    routes: totalRoutes,
    dependencies: totalDependencies,
    nodes: nodes.length,
    edges: edges.length,
    profile,
  };

  return {
    summary,
    failedFiles,
    unresolvedDependencies,
    parsedFiles,
    profile,
    resolutionContext,
    graph,
  };
}
