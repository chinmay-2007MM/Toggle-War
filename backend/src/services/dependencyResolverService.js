import path from 'node:path';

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

/**
 * Resolves an import specifier from sourceRelativePath against discoveredFileSet.
 * Enforces repository root boundaries and distinguishes local vs external vs unresolved.
 */
export function resolveImportTarget(sourceRelativePath, specifier, discoveredFileSet) {
  if (!specifier || typeof specifier !== 'string') {
    return {
      sourcePath: sourceRelativePath,
      specifier: String(specifier || ''),
      targetPath: null,
      packageName: null,
      kind: 'unresolved',
      resolutionStatus: 'unresolved',
    };
  }

  const isRelative =
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier === '.' ||
    specifier === '..';

  if (!isRelative) {
    // Reject absolute OS paths or protocol schemes from resolving locally
    if (specifier.startsWith('/') || /^[A-Za-z]:/.test(specifier)) {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: null,
        packageName: null,
        kind: 'unresolved',
        resolutionStatus: 'unresolved',
      };
    }

    // External npm package (handle scoped @org/pkg vs pkg/subpath)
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
    };
  }

  const sourceDir = path.posix.dirname(sourceRelativePath);
  const joined = path.posix.normalize(path.posix.join(sourceDir, specifier));

  // Protect repository root boundary: never resolve paths escaping repository root
  if (joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) {
    return {
      sourcePath: sourceRelativePath,
      specifier,
      targetPath: null,
      packageName: null,
      kind: 'unresolved',
      resolutionStatus: 'unresolved_out_of_bounds',
    };
  }

  // 1. Exact match
  if (discoveredFileSet.has(joined)) {
    return {
      sourcePath: sourceRelativePath,
      specifier,
      targetPath: joined,
      packageName: null,
      kind: 'local_file',
      resolutionStatus: 'resolved',
    };
  }

  // 2. Try extensions
  for (const ext of RESOLVABLE_EXTENSIONS) {
    const candidate = `${joined}${ext}`;
    if (discoveredFileSet.has(candidate)) {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: candidate,
        packageName: null,
        kind: 'local_file',
        resolutionStatus: 'resolved',
      };
    }
  }

  // 3. Try directory index files
  for (const indexFile of INDEX_FILES) {
    const candidate = path.posix.join(joined, indexFile);
    if (discoveredFileSet.has(candidate)) {
      return {
        sourcePath: sourceRelativePath,
        specifier,
        targetPath: candidate,
        packageName: null,
        kind: 'local_file',
        resolutionStatus: 'resolved',
      };
    }
  }

  return {
    sourcePath: sourceRelativePath,
    specifier,
    targetPath: null,
    packageName: null,
    kind: 'unresolved',
    resolutionStatus: 'unresolved',
  };
}
