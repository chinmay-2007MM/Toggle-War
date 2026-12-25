import fs from 'node:fs/promises';
import path from 'node:path';
import { parseJsonc } from './repositoryProfileService.js';
import { isExcludedDirectory } from '../utils/repositoryFilters.js';

const RESOLVABLE_EXTENSIONS = [
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.json',
];

const INDEX_FILES = [
  'index.js',
  'index.jsx',
  'index.ts',
  'index.tsx',
];

function isExcludedPath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .some((s) => s && isExcludedDirectory(s));
}

function isWithinRepoBoundary(joined) {
  if (!joined || joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) {
    return false;
  }
  return !isExcludedPath(joined);
}

function tryResolveLocalCandidate(joinedPath, discoveredFileSet) {
  if (!isWithinRepoBoundary(joinedPath)) {
    return null;
  }

  if (discoveredFileSet.has(joinedPath)) {
    return joinedPath;
  }

  for (const ext of RESOLVABLE_EXTENSIONS) {
    const candidate = `${joinedPath}${ext}`;
    if (discoveredFileSet.has(candidate)) {
      return candidate;
    }
  }

  for (const indexFile of INDEX_FILES) {
    const candidate = path.posix.join(joinedPath, indexFile);
    if (discoveredFileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

function resolveConfigExtendsPath(fromConfigPath, extendSpecifier, discoveredFileSet) {
  if (typeof extendSpecifier !== 'string' || !extendSpecifier.trim()) return null;
  const spec = extendSpecifier.trim();
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null;

  const dir = path.posix.dirname(fromConfigPath);
  let joined = path.posix.normalize(path.posix.join(dir, spec));
  if (!isWithinRepoBoundary(joined)) return null;

  if (discoveredFileSet.has(joined)) return joined;
  if (!joined.endsWith('.json') && discoveredFileSet.has(`${joined}.json`)) {
    return `${joined}.json`;
  }
  if (discoveredFileSet.has(path.posix.join(joined, 'tsconfig.json'))) {
    return path.posix.join(joined, 'tsconfig.json');
  }
  return null;
}

/**
 * Loads and flattens tsconfig/jsconfig inheritance chains safely within the repo root.
 * Detects cycles and preserves per-directory scoping so aliases never leak across apps.
 */
export async function buildModuleResolutionContext({
  rootDir,
  discoveredFileSet,
  profile = null,
}) {
  const rawConfigCache = new Map();
  const warnings = [];

  const configPaths = Array.from(discoveredFileSet).filter((p) => {
    const base = path.posix.basename(p).toLowerCase();
    return /^(tsconfig|jsconfig)(\.[a-z0-9_-]+)?\.json$/i.test(base) && !isExcludedPath(p);
  });

  async function loadConfig(relPath) {
    if (rawConfigCache.has(relPath)) return rawConfigCache.get(relPath);
    if (!rootDir || !isWithinRepoBoundary(relPath)) return null;

    const resolvedRoot = path.resolve(rootDir);
    const fullPath = path.resolve(resolvedRoot, relPath);
    const rootWithSep = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
    if (!fullPath.startsWith(rootWithSep)) return null;

    try {
      const content = await fs.readFile(fullPath, 'utf8');
      const parsed = parseJsonc(content);
      rawConfigCache.set(relPath, parsed && typeof parsed === 'object' ? parsed : null);
    } catch {
      warnings.push(`Malformed or unreadable config: ${relPath}`);
      rawConfigCache.set(relPath, null);
    }
    return rawConfigCache.get(relPath);
  }

  async function flattenConfig(relPath, visiting = new Set()) {
    if (visiting.has(relPath)) {
      warnings.push(`Circular tsconfig/jsconfig extends detected at ${relPath}`);
      return { baseUrl: null, baseDir: path.posix.dirname(relPath), paths: {}, pathOrigins: {} };
    }
    visiting.add(relPath);

    const raw = await loadConfig(relPath);
    const configDir = path.posix.dirname(relPath);
    let merged = {
      baseUrl: null,
      baseDir: configDir,
      paths: {},
      pathOrigins: {},
    };

    if (!raw) {
      visiting.delete(relPath);
      return merged;
    }

    const extendsList = typeof raw.extends === 'string'
      ? [raw.extends]
      : Array.isArray(raw.extends)
        ? raw.extends.filter((x) => typeof x === 'string')
        : [];

    for (const extSpec of extendsList) {
      const parentPath = resolveConfigExtendsPath(relPath, extSpec, discoveredFileSet);
      if (!parentPath) {
        if (extSpec.startsWith('./') || extSpec.startsWith('../')) {
          warnings.push(`Missing parent config "${extSpec}" referenced by ${relPath}`);
        }
        continue;
      }
      const parent = await flattenConfig(parentPath, visiting);
      if (parent.baseUrl !== null) {
        merged.baseUrl = parent.baseUrl;
        merged.baseDir = parent.baseDir;
      }
      Object.assign(merged.paths, parent.paths);
      Object.assign(merged.pathOrigins, parent.pathOrigins);
    }

    const co = raw.compilerOptions && typeof raw.compilerOptions === 'object' ? raw.compilerOptions : {};
    if (typeof co.baseUrl === 'string' && co.baseUrl.trim()) {
      merged.baseUrl = co.baseUrl.trim();
      merged.baseDir = configDir;
    }

    if (co.paths && typeof co.paths === 'object' && !Array.isArray(co.paths)) {
      for (const [aliasPattern, targets] of Object.entries(co.paths)) {
        if (!Array.isArray(targets)) continue;
        merged.paths[aliasPattern] = targets.filter((t) => typeof t === 'string');
        merged.pathOrigins[aliasPattern] = configDir;
      }
    }

    visiting.delete(relPath);
    return merged;
  }

  const configsByDir = [];
  for (const cfgPath of configPaths) {
    const base = path.posix.basename(cfgPath).toLowerCase();
    // Skip non-primary reference-only configs if a primary tsconfig.json exists in same dir
    const configDir = path.posix.dirname(cfgPath);
    if (
      base !== 'tsconfig.json' &&
      base !== 'jsconfig.json' &&
      discoveredFileSet.has(path.posix.join(configDir === '.' ? '' : configDir, 'tsconfig.json'))
    ) {
      continue;
    }
    const flattened = await flattenConfig(cfgPath);
    configsByDir.push({
      path: cfgPath,
      dir: configDir,
      ...flattened,
    });
  }

  // Sort longest directory prefix first so nested app configs match before root config
  configsByDir.sort((a, b) => {
    const lenA = a.dir === '.' ? 0 : a.dir.length;
    const lenB = b.dir === '.' ? 0 : b.dir.length;
    return lenB - lenA;
  });

  // Explicit workspace package map (only from verified workspace members)
  const workspaceMembers = new Map();
  if (profile?.workspace?.isMonorepo && Array.isArray(profile.workspace.members)) {
    for (const member of profile.workspace.members) {
      if (member?.name && member?.path && !isExcludedPath(member.path)) {
        workspaceMembers.set(member.name, member.path);
      }
    }
  }

  return {
    configsByDir,
    workspaceMembers,
    warnings,
  };
}

function selectConfigForFile(sourceRelativePath, resolutionContext) {
  if (!resolutionContext?.configsByDir?.length) return null;
  const sourceDir = path.posix.dirname(sourceRelativePath);

  for (const cfg of resolutionContext.configsByDir) {
    if (cfg.dir === '.') return cfg;
    if (sourceDir === cfg.dir || sourceDir.startsWith(`${cfg.dir}/`)) {
      return cfg;
    }
  }
  return null;
}

function resolveWithPaths(specifier, cfg, discoveredFileSet) {
  if (!cfg?.paths) return { status: 'none' };

  const matches = new Set();
  for (const [pattern, targets] of Object.entries(cfg.paths)) {
    const originDir = cfg.pathOrigins?.[pattern] ?? cfg.dir;
    const effectiveBase =
      cfg.baseUrl && cfg.baseDir === originDir
        ? path.posix.normalize(path.posix.join(cfg.baseDir, cfg.baseUrl))
        : originDir;

    if (!pattern.includes('*')) {
      if (specifier !== pattern) continue;
      for (const target of targets) {
        const joined = path.posix.normalize(path.posix.join(effectiveBase, target));
        const resolved = tryResolveLocalCandidate(joined, discoveredFileSet);
        if (resolved) matches.add(resolved);
      }
    } else {
      const starIdx = pattern.indexOf('*');
      const prefix = pattern.slice(0, starIdx);
      const suffix = pattern.slice(starIdx + 1);
      if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
      const wildcardMatch = specifier.slice(prefix.length, specifier.length - suffix.length);
      if (!wildcardMatch || wildcardMatch.includes('..')) continue;

      for (const target of targets) {
        const replaced = target.includes('*') ? target.replace('*', wildcardMatch) : target;
        const joined = path.posix.normalize(path.posix.join(effectiveBase, replaced));
        const resolved = tryResolveLocalCandidate(joined, discoveredFileSet);
        if (resolved) matches.add(resolved);
      }
    }
  }

  if (matches.size === 1) {
    return { status: 'resolved', targetPath: Array.from(matches)[0] };
  }
  if (matches.size > 1) {
    return { status: 'ambiguous', candidates: Array.from(matches) };
  }
  return { status: 'none' };
}

/**
 * Resolves an import specifier from sourceRelativePath against discoveredFileSet.
 * Supports relative imports, tsconfig/jsconfig paths aliases (with extends), baseUrl,
 * and explicit workspace packages. Never escapes repository boundaries.
 */
export function resolveImportTarget(
  sourceRelativePath,
  specifier,
  discoveredFileSet,
  resolutionContext = null
) {
  if (!specifier || typeof specifier !== 'string') {
    return {
      sourcePath: sourceRelativePath,
      specifier: String(specifier || ''),
      targetPath: null,
      packageName: null,
      kind: 'unresolved',
      resolutionStatus: 'unresolved',
      resolutionEvidence: null,
    };
  }

  const isRelative =
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier === '.' ||
    specifier === '..';

  if (isRelative) {
    const sourceDir = path.posix.dirname(sourceRelativePath);
    const joined = path.posix.normalize(path.posix.join(sourceDir, specifier));

    if (joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: null,
        packageName: null,
        kind: 'unresolved',
        resolutionStatus: 'unresolved_out_of_bounds',
        resolutionEvidence: null,
      };
    }

    const resolved = tryResolveLocalCandidate(joined, discoveredFileSet);
    if (resolved) {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: resolved,
        packageName: null,
        kind: 'local_file',
        resolutionStatus: 'resolved',
        resolutionEvidence: 'relative_path',
      };
    }

    return {
      sourcePath: sourceRelativePath,
      specifier,
      targetPath: null,
      packageName: null,
      kind: 'unresolved',
      resolutionStatus: 'unresolved',
      resolutionEvidence: null,
    };
  }

  // Reject absolute OS paths or drive letters
  if (specifier.startsWith('/') || /^[A-Za-z]:/.test(specifier)) {
    return {
      sourcePath: sourceRelativePath,
      specifier,
      targetPath: null,
      packageName: null,
      kind: 'unresolved',
      resolutionStatus: 'unresolved',
      resolutionEvidence: null,
    };
  }

  // Try nearest ancestor tsconfig/jsconfig (paths aliases + baseUrl)
  const cfg = selectConfigForFile(sourceRelativePath, resolutionContext);
  if (cfg) {
    const aliasResult = resolveWithPaths(specifier, cfg, discoveredFileSet);
    if (aliasResult.status === 'resolved') {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: aliasResult.targetPath,
        packageName: null,
        kind: 'local_file',
        resolutionStatus: 'resolved',
        resolutionEvidence: 'tsconfig_path_alias',
      };
    }
    if (aliasResult.status === 'ambiguous') {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: null,
        packageName: null,
        kind: 'unresolved',
        resolutionStatus: 'ambiguous',
        resolutionEvidence: 'tsconfig_path_alias',
        candidates: aliasResult.candidates,
      };
    }

    if (cfg.baseUrl) {
      const baseJoined = path.posix.normalize(path.posix.join(cfg.baseDir, cfg.baseUrl, specifier));
      const baseResolved = tryResolveLocalCandidate(baseJoined, discoveredFileSet);
      if (baseResolved) {
        return {
          sourcePath: sourceRelativePath,
          specifier,
          targetPath: baseResolved,
          packageName: null,
          kind: 'local_file',
          resolutionStatus: 'resolved',
          resolutionEvidence: 'tsconfig_base_url',
        };
      }
    }
  }

  // Try explicit workspace package resolution
  if (resolutionContext?.workspaceMembers?.size > 0) {
    const parts = specifier.split('/');
    const pkgName = specifier.startsWith('@') && parts.length >= 2
      ? `${parts[0]}/${parts[1]}`
      : parts[0];
    const memberDir = resolutionContext.workspaceMembers.get(pkgName);
    if (memberDir) {
      const subPath = specifier.slice(pkgName.length).replace(/^\/+/, '');
      const joined = subPath
        ? path.posix.normalize(path.posix.join(memberDir, subPath))
        : path.posix.normalize(path.posix.join(memberDir, 'src'));
      const resolved = tryResolveLocalCandidate(joined, discoveredFileSet) ||
        tryResolveLocalCandidate(memberDir, discoveredFileSet);
      if (resolved) {
        return {
          sourcePath: sourceRelativePath,
          specifier,
          targetPath: resolved,
          packageName: null,
          kind: 'local_file',
          resolutionStatus: 'resolved',
          resolutionEvidence: 'workspace_package',
        };
      }
    }
  }

  // Otherwise classify as external npm package
  const parts = specifier.split('/');
  const packageName = specifier.startsWith('@') && parts.length >= 2
    ? `${parts[0]}/${parts[1]}`
    : parts[0];

  return {
    sourcePath: sourceRelativePath,
    specifier,
    targetPath: null,
    packageName,
    kind: 'external_package',
    resolutionStatus: 'external',
    resolutionEvidence: 'external_package',
  };
}
