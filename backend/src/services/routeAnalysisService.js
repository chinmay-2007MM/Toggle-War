import { resolveImportTarget } from './dependencyResolverService.js';

const EXPRESS_HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'delete',
  'patch',
  'options',
  'head',
  'all',
]);

const EXPRESS_TARGET_HINT = /(app|router|route|server)$/i;

function joinRoutePaths(prefix, localPath) {
  const cleanPrefix = typeof prefix === 'string' ? prefix.replace(/\/+$/, '') : '';
  const cleanLocal = typeof localPath === 'string' ? localPath.trim() : '';

  if (!cleanLocal || cleanLocal === '/') {
    return cleanPrefix || '/';
  }
  const normalizedLocal = cleanLocal.startsWith('/') ? cleanLocal : `/${cleanLocal}`;
  const combined = `${cleanPrefix}${normalizedLocal}`.replace(/\/+/g, '/');
  return combined.length > 1 ? combined.replace(/\/+$/, '') : combined;
}

/**
 * Extracts statically identifiable Express-style API routes from parsed AST call expressions.
 * Marks dynamically constructed route paths as unresolved instead of inventing paths.
 */
export function extractRoutesFromParsedFile(parsedFile) {
  if (!parsedFile || !parsedFile.ok) {
    return [];
  }

  const routes = [];

  for (const call of parsedFile.calls) {
    if (!call.objectName || !call.methodName) {
      continue;
    }

    const method = call.methodName.toLowerCase();
    if (!EXPRESS_HTTP_METHODS.has(method)) {
      continue;
    }

    if (!EXPRESS_TARGET_HINT.test(call.objectName)) {
      continue;
    }

    const args = call.rawArgs || [];
    if (args.length === 0) {
      continue;
    }

    const firstArg = args[0];
    const lastArg = args[args.length - 1];

    const routePath = firstArg.literalValue;
    const isResolved = typeof routePath === 'string' && routePath.length > 0;

    let handlerName = null;
    if (args.length >= 2 && lastArg?.text) {
      const trimmed = lastArg.text.trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(trimmed)) {
        handlerName = trimmed;
      } else {
        handlerName = '<inline>';
      }
    }

    routes.push({
      method: method.toUpperCase(),
      path: isResolved ? routePath : null,
      handlerName,
      objectName: call.objectName,
      relativePath: parsedFile.relativePath,
      line: call.line,
      resolutionStatus: isResolved ? 'resolved' : 'unresolved',
    });
  }

  return routes;
}

function buildFileImportBindings(parsedFile, discoveredFileSet, resolutionContext) {
  const bindings = new Map();
  for (const imp of parsedFile.imports || []) {
    const resolved = resolveImportTarget(
      parsedFile.relativePath,
      imp.source,
      discoveredFileSet,
      resolutionContext
    );
    if (resolved.resolutionStatus !== 'resolved' || !resolved.targetPath) continue;
    if (imp.defaultImport) {
      bindings.set(imp.defaultImport, resolved.targetPath);
    }
    for (const named of imp.namedImports || []) {
      bindings.set(named, resolved.targetPath);
    }
  }
  return bindings;
}

/**
 * Resolves effective Express API paths across single, nested, and multi-mounted routers.
 * Distinguishes real router mounts from arbitrary middleware, prevents cycles, and deduplicates.
 */
export function resolveMountedRoutes(
  parsedFiles,
  discoveredFileSet,
  resolutionContext = null
) {
  const localRoutesByFile = new Map();
  const routerVarsByFile = new Map();
  const importsByFile = new Map();

  for (const pf of parsedFiles) {
    if (!pf?.ok) continue;
    localRoutesByFile.set(pf.relativePath, extractRoutesFromParsedFile(pf));
    routerVarsByFile.set(
      pf.relativePath,
      new Set((pf.routerVariables || []).map((rv) => rv.name))
    );
    importsByFile.set(
      pf.relativePath,
      buildFileImportBindings(pf, discoveredFileSet, resolutionContext)
    );
  }

  // First pass: collect raw mount edges (sourceFile -> targetFile with prefix)
  const mountsByParent = new Map();
  const addMount = (parentFile, mount) => {
    if (!mountsByParent.has(parentFile)) mountsByParent.set(parentFile, []);
    mountsByParent.get(parentFile).push(mount);
  };

  for (const pf of parsedFiles) {
    if (!pf?.ok) continue;
    const routerVars = routerVarsByFile.get(pf.relativePath);
    const imports = importsByFile.get(pf.relativePath);

    for (const call of pf.calls || []) {
      if (call.methodName !== 'use' || !call.objectName) continue;
      if (!EXPRESS_TARGET_HINT.test(call.objectName) && !routerVars.has(call.objectName)) {
        continue;
      }

      const args = call.rawArgs || [];
      if (args.length < 2) continue;

      const prefixArg = args[0];
      const prefixLiteral =
        typeof prefixArg?.literalValue === 'string' && prefixArg.literalValue.startsWith('/')
          ? prefixArg.literalValue
          : null;
      const isDynamicPrefix = prefixLiteral === null;

      // Inspect trailing argument(s) for imported router bindings (skip middleware callbacks)
      const targetArg = args[args.length - 1];
      const targetName = targetArg?.text?.trim();
      if (!targetName || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(targetName)) continue;

      const targetFile = imports.get(targetName);
      if (!targetFile) continue;

      addMount(pf.relativePath, {
        parentFile: pf.relativePath,
        targetFile,
        targetName,
        prefix: prefixLiteral,
        isDynamicPrefix,
        line: call.line,
      });
    }
  }

  // Determine which files actually look like Express routers (have local routes, Router(), or sub-mounts)
  function isRouterEvidenceFile(filePath, seen = new Set()) {
    if (seen.has(filePath)) return false;
    seen.add(filePath);
    if ((localRoutesByFile.get(filePath) || []).length > 0) return true;
    if ((routerVarsByFile.get(filePath) || []).size > 0) return true;
    const subMounts = mountsByParent.get(filePath) || [];
    return subMounts.some((m) => isRouterEvidenceFile(m.targetFile, seen));
  }

  // Propagate verified mount prefixes with cycle prevention
  const effectivePrefixesByFile = new Map(); // filePath -> Array<{ prefix, isDynamic, chain }>

  function propagate(filePath, currentPrefix, isDynamic, chain, visiting) {
    if (visiting.has(filePath)) return;
    visiting.add(filePath);

    const childMounts = mountsByParent.get(filePath) || [];
    for (const m of childMounts) {
      if (!isRouterEvidenceFile(m.targetFile)) continue;

      const nextDynamic = isDynamic || m.isDynamicPrefix;
      const nextPrefix = nextDynamic
        ? currentPrefix
        : joinRoutePaths(currentPrefix, m.prefix || '');
      const nextChain = [
        ...chain,
        {
          parentFile: m.parentFile,
          line: m.line,
          prefix: m.isDynamicPrefix ? '<dynamic>' : m.prefix,
        },
      ];

      if (!effectivePrefixesByFile.has(m.targetFile)) {
        effectivePrefixesByFile.set(m.targetFile, []);
      }
      effectivePrefixesByFile.get(m.targetFile).push({
        prefix: nextPrefix,
        isDynamic: nextDynamic,
        chain: nextChain,
      });

      propagate(m.targetFile, nextPrefix, nextDynamic, nextChain, visiting);
    }

    visiting.delete(filePath);
  }

  // Root mount callers = files that mount routers but are not themselves mounted by another file
  const mountedTargets = new Set();
  for (const list of mountsByParent.values()) {
    for (const m of list) {
      if (isRouterEvidenceFile(m.targetFile)) {
        mountedTargets.add(m.targetFile);
      }
    }
  }

  for (const parentFile of mountsByParent.keys()) {
    if (!mountedTargets.has(parentFile)) {
      propagate(parentFile, '', false, [], new Set());
    }
  }

  // Compose final deduplicated route list
  const dedupe = new Set();
  const resolvedRoutes = [];

  for (const pf of parsedFiles) {
    if (!pf?.ok) continue;
    const localRoutes = localRoutesByFile.get(pf.relativePath) || [];
    const mounts = effectivePrefixesByFile.get(pf.relativePath) || [];

    for (const r of localRoutes) {
      if (mounts.length === 0) {
        const key = `${r.relativePath}:${r.line}:${r.method}:${r.path || '<dynamic>'}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);
        resolvedRoutes.push({
          ...r,
          localPath: r.path,
          prefix: '',
          fullPath: r.path,
          mountChain: [],
        });
        continue;
      }

      for (const mount of mounts) {
        let fullPath = null;
        let resolutionStatus = 'unresolved';

        if (r.path && !mount.isDynamic) {
          fullPath = joinRoutePaths(mount.prefix, r.path);
          resolutionStatus = 'resolved';
        } else if (r.path && mount.isDynamic) {
          fullPath = r.path;
          resolutionStatus = 'partial';
        }

        const key = `${r.relativePath}:${r.line}:${r.method}:${fullPath || '<dynamic>'}:${mount.prefix}:${mount.isDynamic}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        resolvedRoutes.push({
          ...r,
          localPath: r.path,
          prefix: mount.isDynamic ? '<dynamic>' : mount.prefix,
          path: fullPath,
          fullPath,
          mountChain: mount.chain,
          resolutionStatus,
        });
      }
    }
  }

  return resolvedRoutes;
}
