import path from 'node:path';

export class SecurityValidationError extends Error {
  constructor(message, code = 'SECURITY_VALIDATION_ERROR', statusCode = 400) {
    super(message);
    this.name = 'SecurityValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const GITHUB_REPO_PATH_REGEX = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

/**
 * Strictly validates a public GitHub repository URL.
 * Allows only https://github.com/<owner>/<repo>[.git] with no credentials,
 * unexpected ports, query strings, fragments, or extra path segments.
 */
export function validateGitHubUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new SecurityValidationError('Repository URL is required.', 'INVALID_GITHUB_URL', 400);
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SecurityValidationError('Malformed repository URL.', 'INVALID_GITHUB_URL', 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new SecurityValidationError(
      'Only HTTPS GitHub repository URLs are permitted.',
      'INVALID_GITHUB_PROTOCOL',
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw new SecurityValidationError(
      'Credentials in repository URLs are not permitted.',
      'URL_CREDENTIALS_FORBIDDEN',
      400
    );
  }

  if (parsed.port) {
    throw new SecurityValidationError(
      'Custom ports in repository URLs are not permitted.',
      'URL_PORT_FORBIDDEN',
      400
    );
  }

  if (parsed.hostname.toLowerCase() !== 'github.com') {
    throw new SecurityValidationError(
      'Only exact github.com repository URLs are permitted.',
      'UNTRUSTED_HOST',
      400
    );
  }

  if (parsed.search || parsed.hash) {
    throw new SecurityValidationError(
      'Query parameters and fragments are not permitted in repository URLs.',
      'UNSUPPORTED_GITHUB_URL_PARTS',
      400
    );
  }

  const match = GITHUB_REPO_PATH_REGEX.exec(parsed.pathname);
  if (!match) {
    throw new SecurityValidationError(
      'Unsupported GitHub repository URL path. Expected https://github.com/owner/repository.',
      'UNSUPPORTED_GITHUB_PATH',
      400
    );
  }

  const [, owner, repoName] = match;
  if (owner === '.' || owner === '..' || repoName === '.' || repoName === '..') {
    throw new SecurityValidationError(
      'Invalid owner or repository name in GitHub URL.',
      'INVALID_GITHUB_URL',
      400
    );
  }

  return {
    owner,
    repoName,
    displayUrl: `https://github.com/${owner}/${repoName}`,
    cloneUrl: `https://github.com/${owner}/${repoName}.git`,
  };
}

/**
 * Validates and resolves an archive entry path so it cannot escape baseDir.
 * Rejects null bytes, drive letters, leading slashes, and '..' traversal segments.
 */
export function resolveSafeEntryPath(baseDir, entryName) {
  if (typeof entryName !== 'string' || !entryName || entryName.includes('\0')) {
    throw new SecurityValidationError('Invalid archive entry path.', 'INVALID_ARCHIVE_PATH', 400);
  }

  if (/^[A-Za-z]:/.test(entryName) || entryName.startsWith('/') || entryName.startsWith('\\')) {
    throw new SecurityValidationError(
      'Absolute paths are not permitted in ZIP archives.',
      'ZIP_PATH_TRAVERSAL',
      400
    );
  }

  const normalized = entryName.replace(/\\/g, '/');
  const rawSegments = normalized.split('/');
  const cleanSegments = [];

  for (const segment of rawSegments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      throw new SecurityValidationError(
        'Path traversal sequences (..) are not permitted in ZIP archives.',
        'ZIP_PATH_TRAVERSAL',
        400
      );
    }
    cleanSegments.push(segment);
  }

  const resolvedBase = path.resolve(baseDir);
  if (cleanSegments.length === 0) {
    return {
      resolvedTarget: resolvedBase,
      relativePath: '',
    };
  }

  const resolvedTarget = path.resolve(resolvedBase, ...cleanSegments);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`;

  if (!resolvedTarget.startsWith(baseWithSep)) {
    throw new SecurityValidationError(
      'Archive entry escapes the extraction directory.',
      'ZIP_PATH_TRAVERSAL',
      400
    );
  }

  return {
    resolvedTarget,
    relativePath: cleanSegments.join('/'),
  };
}
