import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { env } from '../config/env.js';
import { resolveSafeEntryPath, SecurityValidationError } from '../utils/pathSecurity.js';
import { discoverRepositoryFiles } from './fileDiscoveryService.js';
import {
  cleanupIngestionSession,
  completeIngestionSession,
  createIngestionSession,
} from './sessionStore.js';

function hasZipMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return false;
  }
  // PK\x03\x04 (local file header), PK\x05\x06 (empty archive), PK\x07\x08 (spanned)
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  );
}

function isSymlinkEntry(entry) {
  const unixMode = (entry.header.attr >>> 16) & 0o170000;
  return unixMode === 0o120000;
}

function deriveSafeRepoName(originalName) {
  const base = path.basename(originalName || 'uploaded-repo', path.extname(originalName || ''));
  const sanitized = base.replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^-+|-+$/g, '');
  return sanitized || 'uploaded-repo';
}

export async function ingestZipRepository(file, limits = {}) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new SecurityValidationError('ZIP archive file is required.', 'ZIP_FILE_REQUIRED', 400);
  }

  const maxEntries = limits.maxEntries ?? env.ingestion.maxZipEntries;
  const maxUncompressedBytes =
    limits.maxUncompressedBytes ?? env.ingestion.maxZipUncompressedBytes;

  if (!hasZipMagicBytes(file.buffer)) {
    throw new SecurityValidationError(
      'Uploaded file is not a valid ZIP archive.',
      'INVALID_ZIP_SIGNATURE',
      400
    );
  }

  let zip;
  let entries;
  try {
    zip = new AdmZip(file.buffer);
    entries = zip.getEntries();
  } catch {
    throw new SecurityValidationError(
      'Malformed or corrupted ZIP archive.',
      'MALFORMED_ZIP_ARCHIVE',
      400
    );
  }

  if (entries.length > maxEntries) {
    throw new SecurityValidationError(
      `ZIP archive exceeds maximum entry limit (${maxEntries}).`,
      'ZIP_ENTRY_LIMIT_EXCEEDED',
      413
    );
  }

  let declaredUncompressedBytes = 0;
  for (const entry of entries) {
    declaredUncompressedBytes += entry.header.size || 0;
    if (declaredUncompressedBytes > maxUncompressedBytes) {
      throw new SecurityValidationError(
        'ZIP archive exceeds maximum uncompressed size limit.',
        'ZIP_UNCOMPRESSED_LIMIT_EXCEEDED',
        413
      );
    }
  }

  const session = await createIngestionSession({
    name: deriveSafeRepoName(file.originalname),
    source: 'zip',
  });

  try {
    let actualUncompressedBytes = 0;

    for (const entry of entries) {
      if (isSymlinkEntry(entry)) {
        throw new SecurityValidationError(
          'Symbolic links are not permitted inside ZIP archives.',
          'ZIP_SYMLINK_FORBIDDEN',
          400
        );
      }

      const { resolvedTarget, relativePath } = resolveSafeEntryPath(
        session.tempDir,
        entry.entryName
      );

      if (!relativePath) {
        continue;
      }

      if (entry.isDirectory) {
        await fs.mkdir(resolvedTarget, { recursive: true });
        continue;
      }

      const data = entry.getData();
      actualUncompressedBytes += data.length;
      if (actualUncompressedBytes > maxUncompressedBytes) {
        throw new SecurityValidationError(
          'ZIP archive exceeds maximum uncompressed size limit.',
          'ZIP_UNCOMPRESSED_LIMIT_EXCEEDED',
          413
        );
      }

      await fs.mkdir(path.dirname(resolvedTarget), { recursive: true });
      await fs.writeFile(resolvedTarget, data);
    }

    const discovery = await discoverRepositoryFiles(session.tempDir);
    completeIngestionSession(session.id, discovery);

    return {
      id: session.id,
      name: session.name,
      source: session.source,
      status: 'completed',
      totalFiles: discovery.totalFiles,
      supportedFiles: discovery.supportedFiles,
      excludedFiles: discovery.excludedFiles,
      languages: discovery.languages,
    };
  } catch (err) {
    await cleanupIngestionSession(session.id);
    throw err;
  }
}
