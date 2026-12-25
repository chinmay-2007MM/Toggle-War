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
 * Categorizes every exclusion reason so unsupported languages are never silently ignored.
 */
export async function discoverRepositoryFiles(rootDir, options = {}) {
  const maxFiles = options.maxFiles ?? env.ingestion.maxDiscoveredFiles;
  const maxFileSizeBytes = options.maxFileSizeBytes ?? env.ingestion.maxFileSizeBytes;

  let totalFiles = 0;
  let supportedFiles = 0;
  let excludedFiles = 0;
  let excludedDirectories = 0;
  let excludedSymlinks = 0;
  const excludedBreakdown = {
    excludedDirectory: 0,
    symlink: 0,
    sensitiveFile: 0,
    binaryOrMedia: 0,
    unsupportedLanguage: 0,
    oversizedFile: 0,
  };
  const unsupportedExtCounts = {};
  const languages = {};
  const files = [];

  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        excludedSymlinks += 1;
        excludedBreakdown.symlink += 1;
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (isExcludedDirectory(entry.name)) {
          excludedDirectories += 1;
          excludedBreakdown.excludedDirectory += 1;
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

      if (isSensitiveFile(entry.name)) {
        excludedFiles += 1;
        excludedBreakdown.sensitiveFile += 1;
        continue;
      }

      if (isBinaryOrMediaFile(entry.name)) {
        excludedFiles += 1;
        excludedBreakdown.binaryOrMedia += 1;
        continue;
      }

      const classification = classifySupportedFile(entry.name);
      if (!classification) {
        excludedFiles += 1;
        excludedBreakdown.unsupportedLanguage += 1;
        const ext = path.extname(entry.name).toLowerCase() || '(no extension)';
        unsupportedExtCounts[ext] = (unsupportedExtCounts[ext] || 0) + 1;
        continue;
      }

      const stat = await fs.stat(fullPath);
      if (stat.size > maxFileSizeBytes) {
        excludedFiles += 1;
        excludedBreakdown.oversizedFile += 1;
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

  const unsupportedExtensions = Object.entries(unsupportedExtCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([extension, count]) => ({ extension, count }));

  return {
    totalFiles,
    supportedFiles,
    excludedFiles,
    excludedDirectories,
    excludedSymlinks,
    excludedBreakdown,
    unsupportedExtensions,
    languages,
    files,
  };
}
