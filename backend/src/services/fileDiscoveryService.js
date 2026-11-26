import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { SecurityValidationError } from '../utils/pathSecurity.js';
import {
  classifySupportedFile,
  isBinaryOrMediaFile,
  isExcludedDirectory,
  isSensitiveFile,
} from '../utils/repositoryFilters.js';

/**
 * Recursively discovers supported source files in rootDir while excluding
 * sensitive files, build/cache directories, binaries, and oversized files.
 */
export async function discoverRepositoryFiles(rootDir, options = {}) {
  const maxFiles = options.maxFiles ?? env.ingestion.maxDiscoveredFiles;
  const maxFileSizeBytes = options.maxFileSizeBytes ?? env.ingestion.maxFileSizeBytes;

  let totalFiles = 0;
  let supportedFiles = 0;
  let excludedFiles = 0;
  const languages = {};
  const files = [];

  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        excludedFiles += 1;
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (isExcludedDirectory(entry.name)) {
          excludedFiles += 1;
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      totalFiles += 1;
      if (totalFiles > maxFiles) {
        throw new SecurityValidationError(
          `Repository exceeds maximum allowed file count (${maxFiles}).`,
          'FILE_COUNT_LIMIT_EXCEEDED',
          413
        );
      }

      if (isSensitiveFile(entry.name) || isBinaryOrMediaFile(entry.name)) {
        excludedFiles += 1;
        continue;
      }

      const classification = classifySupportedFile(entry.name);
      if (!classification) {
        excludedFiles += 1;
        continue;
      }

      const stat = await fs.stat(fullPath);
      if (stat.size > maxFileSizeBytes) {
        excludedFiles += 1;
        continue;
      }

      const relativePath = path.relative(rootDir, fullPath).split(path.sep).join('/');
      supportedFiles += 1;
      languages[classification.language] = (languages[classification.language] || 0) + 1;

      files.push({
        relativePath,
        extension: classification.extension,
        language: classification.language,
        size: stat.size,
      });
    }
  }

  await walk(rootDir);

  return {
    totalFiles,
    supportedFiles,
    excludedFiles,
    languages,
    files,
  };
}
