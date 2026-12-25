import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import {
  isBinaryOrMediaFile,
  isExcludedDirectory,
  isSensitiveFile,
} from '../utils/repositoryFilters.js';

const MAX_SOURCE_FILE_BYTES = 1024 * 1024; // 1 MB
const MAX_LINES_RETURNED = 300;
const MAX_RESPONSE_CHARS = 120 * 1024; // 120 KB

export class SourceFileAccessError extends Error {
  constructor(message, code = 'SOURCE_FILE_ERROR', statusCode = 400) {
    super(message);
    this.name = 'SourceFileAccessError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function isPathInsideRoot(realTarget, realRoot) {
  const rootWithSep = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
  if (process.platform === 'win32') {
    return realTarget.toLowerCase().startsWith(rootWithSep.toLowerCase());
  }
  return realTarget.startsWith(rootWithSep);
}

function checkEncodedTraversalOrNull(raw) {
  if (raw.includes('\0') || /%00/i.test(raw)) {
    throw new SourceFileAccessError('Null bytes are not permitted in file paths.', 'INVALID_FILE_PATH', 400);
  }

  let candidate = raw;
  for (let pass = 0; pass < 3; pass += 1) {
    let decoded;
    try {
      decoded = decodeURIComponent(candidate);
    } catch {
      break;
    }
    if (decoded === candidate) break;
    if (decoded.includes('\0')) {
      throw new SourceFileAccessError('Null bytes are not permitted in file paths.', 'INVALID_FILE_PATH', 400);
    }
    const norm = decoded.replace(/\\/g, '/');
    if (
      /^[A-Za-z]:/.test(decoded) ||
      norm.startsWith('/') ||
      norm.split('/').some((seg) => seg === '..')
    ) {
      throw new SourceFileAccessError(
        'Encoded path traversal sequences are not permitted.',
        'PATH_TRAVERSAL_BLOCKED',
        403
      );
    }
    candidate = decoded;
  }
}

function validateAndNormalizePath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new SourceFileAccessError('File path query parameter is required.', 'INVALID_FILE_PATH', 400);
  }
  const trimmed = rawPath.trim();
  checkEncodedTraversalOrNull(trimmed);

  // Reject Windows drive letters, UNC paths, device paths, and leading slashes
  if (
    /^[A-Za-z]:/.test(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\')
  ) {
    throw new SourceFileAccessError(
      'Absolute file paths are not permitted.',
      'PATH_TRAVERSAL_BLOCKED',
      403
    );
  }

  const normalized = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new SourceFileAccessError('File path cannot be empty.', 'INVALID_FILE_PATH', 400);
  }

  for (const seg of segments) {
    if (seg === '..') {
      throw new SourceFileAccessError(
        'Path traversal sequences (..) are not permitted.',
        'PATH_TRAVERSAL_BLOCKED',
        403
      );
    }
    if (seg.includes(':')) {
      throw new SourceFileAccessError(
        'Colon characters are not permitted in repository path segments.',
        'PATH_TRAVERSAL_BLOCKED',
        403
      );
    }
    if (isExcludedDirectory(seg)) {
      throw new SourceFileAccessError(
        'Access to excluded repository directories is forbidden.',
        'EXCLUDED_FILE_FORBIDDEN',
        403
      );
    }
  }

  const fileName = segments[segments.length - 1];
  if (isSensitiveFile(fileName)) {
    throw new SourceFileAccessError(
      'Access to sensitive or credential files is forbidden.',
      'SENSITIVE_FILE_FORBIDDEN',
      403
    );
  }
  if (isBinaryOrMediaFile(fileName)) {
    throw new SourceFileAccessError(
      'Binary and media files are not supported in the code viewer.',
      'UNSUPPORTED_FILE_TYPE',
      415
    );
  }

  return segments;
}

function parseLineParam(value, name) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) {
    throw new SourceFileAccessError(
      `Invalid ${name}: expected a positive integer.`,
      'INVALID_LINE_RANGE',
      400
    );
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new SourceFileAccessError(
      `Invalid ${name}: expected a positive integer.`,
      'INVALID_LINE_RANGE',
      400
    );
  }
  return parsed;
}

/**
 * Verifies every intermediate parent directory and the target itself are not symlinks
 * and remain strictly inside realRoot.
 */
async function assertNoSymlinksAndRealContainment(realRoot, segments) {
  let current = realRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        throw new SourceFileAccessError(
          'Requested source file was not found in this repository.',
          'FILE_NOT_FOUND',
          404
        );
      }
      throw new SourceFileAccessError('Unable to access requested file.', 'FILE_ACCESS_ERROR', 500);
    }

    if (stat.isSymbolicLink()) {
      throw new SourceFileAccessError(
        'Symbolic links are not permitted in the code viewer.',
        'SYMLINK_FORBIDDEN',
        403
      );
    }
  }

  let realTarget;
  try {
    realTarget = await fs.realpath(current);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new SourceFileAccessError(
        'Requested source file was not found in this repository.',
        'FILE_NOT_FOUND',
        404
      );
    }
    throw new SourceFileAccessError('Unable to resolve requested file path.', 'FILE_ACCESS_ERROR', 500);
  }

  if (!isPathInsideRoot(realTarget, realRoot)) {
    throw new SourceFileAccessError(
      'Requested path escapes the repository boundary.',
      'PATH_TRAVERSAL_BLOCKED',
      403
    );
  }

  return realTarget;
}

/**
 * Safely reads a line-numbered excerpt or bounded source file from an active repository session.
 * Strictly read-only; enforces intermediate symlink rejection, realpath containment,
 * and descriptor-based reads (O_NOFOLLOW where supported) to prevent TOCTOU escapes.
 */
export async function readSessionSourceFile(session, rawPath, { startLine, endLine } = {}) {
  const segments = validateAndNormalizePath(rawPath);
  const relativePath = segments.join('/');
  const reqStart = parseLineParam(startLine, 'startLine');
  const reqEnd = parseLineParam(endLine, 'endLine');

  if (reqStart !== null && reqEnd !== null && reqEnd < reqStart) {
    throw new SourceFileAccessError(
      'endLine must be greater than or equal to startLine.',
      'INVALID_LINE_RANGE',
      400
    );
  }

  if (!session?.tempDir) {
    throw new SourceFileAccessError('Repository storage is unavailable.', 'SESSION_STORAGE_UNAVAILABLE', 404);
  }

  let realRoot;
  try {
    realRoot = await fs.realpath(path.resolve(session.tempDir));
  } catch {
    throw new SourceFileAccessError('Repository storage is unavailable.', 'SESSION_STORAGE_UNAVAILABLE', 404);
  }

  // Lexical pre-check before touching target segments
  const lexicalTarget = path.resolve(realRoot, relativePath);
  if (!isPathInsideRoot(lexicalTarget, realRoot)) {
    throw new SourceFileAccessError(
      'Requested path escapes the repository boundary.',
      'PATH_TRAVERSAL_BLOCKED',
      403
    );
  }

  // Walk every intermediate segment to reject directory symlinks + verify realpath containment
  const realTarget = await assertNoSymlinksAndRealContainment(realRoot, segments);

  // Open descriptor with O_NOFOLLOW (when supported by OS) and validate stat/read on the open handle
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
  let fileHandle = null;
  let content;
  try {
    try {
      fileHandle = await fs.open(realTarget, openFlags);
    } catch (err) {
      if (err?.code === 'ELOOP') {
        throw new SourceFileAccessError(
          'Symbolic links are not permitted in the code viewer.',
          'SYMLINK_FORBIDDEN',
          403
        );
      }
      if (err?.code === 'ENOENT') {
        throw new SourceFileAccessError(
          'Requested source file was not found in this repository.',
          'FILE_NOT_FOUND',
          404
        );
      }
      throw new SourceFileAccessError('Unable to open requested file.', 'FILE_ACCESS_ERROR', 500);
    }

    const stat = await fileHandle.stat();
    if (!stat.isFile()) {
      throw new SourceFileAccessError('Requested path is not a regular file.', 'NOT_A_FILE', 400);
    }
    if (stat.size > MAX_SOURCE_FILE_BYTES) {
      throw new SourceFileAccessError(
        'File exceeds the maximum readable size limit (1 MB).',
        'FILE_TOO_LARGE',
        413
      );
    }

    content = await fileHandle.readFile('utf8');
  } finally {
    if (fileHandle) {
      await fileHandle.close().catch(() => {});
    }
  }

  if (content.includes('\u0000')) {
    throw new SourceFileAccessError(
      'Binary content is not supported in the code viewer.',
      'UNSUPPORTED_FILE_TYPE',
      415
    );
  }

  const allLines = content.split(/\r?\n/);
  const totalLines = allLines.length;

  let sliceStart = reqStart !== null ? Math.min(reqStart, totalLines) : 1;
  let sliceEnd =
    reqEnd !== null
      ? Math.min(reqEnd, totalLines)
      : Math.min(totalLines, sliceStart + MAX_LINES_RETURNED - 1);

  let truncated = false;
  if (sliceEnd - sliceStart + 1 > MAX_LINES_RETURNED) {
    sliceEnd = sliceStart + MAX_LINES_RETURNED - 1;
    truncated = true;
  } else if (reqStart === null && reqEnd === null && totalLines > MAX_LINES_RETURNED) {
    truncated = true;
  }

  const lines = [];
  let charCount = 0;
  for (let num = sliceStart; num <= sliceEnd; num += 1) {
    const text = allLines[num - 1] ?? '';
    if (charCount + text.length > MAX_RESPONSE_CHARS && lines.length > 0) {
      truncated = true;
      break;
    }
    charCount += text.length + 1;
    lines.push({ number: num, content: text });
  }

  const actualEndLine = lines.length > 0 ? lines[lines.length - 1].number : sliceStart;

  return {
    filePath: relativePath,
    language: path.posix.extname(relativePath).replace(/^\./, '').toLowerCase() || 'text',
    totalLines,
    startLine: sliceStart,
    endLine: actualEndLine,
    truncated,
    readOnly: true,
    lines,
  };
}
