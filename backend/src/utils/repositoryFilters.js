import path from 'node:path';

export const EXCLUDED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'vendor',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.output',
  'out',
  'tmp',
  '__pycache__',
  '.venv',
  'venv',
]);

export const SUPPORTED_EXTENSIONS = new Map([
  ['.js', 'javascript'],
  ['.jsx', 'javascript'],
  ['.mjs', 'javascript'],
  ['.cjs', 'javascript'],
  ['.ts', 'typescript'],
  ['.tsx', 'typescript'],
  ['.py', 'python'],
  ['.pyi', 'python'],
  ['.json', 'json'],
  ['.toml', 'toml'],
  ['.yaml', 'yaml'],
  ['.yml', 'yaml'],
  ['.html', 'html'],
  ['.css', 'css'],
  ['.scss', 'scss'],
  ['.md', 'markdown'],
]);

const SENSITIVE_FILENAMES = new Set([
  '.env',
  '.npmrc',
  '.pypirc',
  '.netrc',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'credentials.json',
  'service-account.json',
]);

const SENSITIVE_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.crt',
  '.der',
  '.jks',
  '.keystore',
]);

const BINARY_OR_MEDIA_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.tiff',
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.7z',
  '.rar',
  '.pdf',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.dat',
  '.wasm',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.pyc',
  '.class',
  '.jar',
  '.sqlite',
  '.db',
]);

export function isExcludedDirectory(dirName) {
  return EXCLUDED_DIRECTORIES.has(dirName.toLowerCase());
}

export function isSensitiveFile(fileName) {
  const lower = fileName.toLowerCase();
  if (SENSITIVE_FILENAMES.has(lower)) {
    return true;
  }
  if (lower.startsWith('.env.')) {
    return true;
  }
  const ext = path.extname(lower);
  return SENSITIVE_EXTENSIONS.has(ext);
}

export function isBinaryOrMediaFile(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  return BINARY_OR_MEDIA_EXTENSIONS.has(ext);
}

export function classifySupportedFile(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  const language = SUPPORTED_EXTENSIONS.get(ext);
  if (!language) {
    return null;
  }
  return { extension: ext, language };
}
