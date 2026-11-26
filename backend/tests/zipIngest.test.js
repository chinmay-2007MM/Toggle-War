import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import AdmZip from 'adm-zip';
import { createApp } from '../src/app.js';
import { createRepositoryRouter } from '../src/routes/repositoryRoutes.js';
import { ingestZipRepository } from '../src/services/zipService.js';
import { cleanupIngestionSession } from '../src/services/sessionStore.js';

function createSampleZipBuffer(entries) {
  const zip = new AdmZip();
  for (const [name, content] of entries) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }
  return zip.toBuffer();
}

test('ZIP: valid ZIP upload succeeds through POST /api/repos/ingest/zip', async () => {
  const app = createApp();
  const server = app.listen(0);
  let sessionId;

  try {
    const { port } = server.address();
    const buffer = createSampleZipBuffer([
      ['src/app.ts', 'export const hello = "world";\n'],
      ['src/styles.css', 'body { margin: 0; }\n'],
      ['.env', 'SECRET_KEY=should_be_excluded\n'],
    ]);

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: 'application/zip' }), 'demo-repo.zip');

    const res = await fetch(`http://127.0.0.1:${port}/api/repos/ingest/zip`, {
      method: 'POST',
      body: form,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.repository.name, 'demo-repo');
    assert.equal(body.repository.source, 'zip');
    assert.equal(body.repository.totalFiles, 3);
    assert.equal(body.repository.supportedFiles, 2);
    assert.equal(body.repository.excludedFiles, 1);
    assert.equal(body.repository.languages.typescript, 1);
    assert.equal(body.repository.languages.css, 1);
    sessionId = body.repository.id;
  } finally {
    if (sessionId) {
      await cleanupIngestionSession(sessionId);
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ZIP: rejects non-ZIP file even with .zip filename', async () => {
  await assert.rejects(
    () =>
      ingestZipRepository({
        originalname: 'fake.zip',
        buffer: Buffer.from('this is plain text, not a zip archive'),
      }),
    { code: 'INVALID_ZIP_SIGNATURE', statusCode: 400 }
  );
});

test('ZIP: rejects oversized upload via Multer limit', async () => {
  const app = express();
  app.use('/api/repos', createRepositoryRouter({ maxZipSizeBytes: 100 }));
  app.use((err, _req, res, _next) => {
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      success: false,
      code: err.code,
    });
  });

  const server = app.listen(0);
  try {
    const { port } = server.address();
    const bigBuffer = createSampleZipBuffer([['big.js', 'a'.repeat(500)]]);
    const form = new FormData();
    form.append('file', new Blob([bigBuffer], { type: 'application/zip' }), 'big.zip');

    const res = await fetch(`http://127.0.0.1:${port}/api/repos/ingest/zip`, {
      method: 'POST',
      body: form,
    });

    assert.equal(res.status, 413);
    const body = await res.json();
    assert.equal(body.code, 'LIMIT_FILE_SIZE');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ZIP: rejects archive containing ../ path traversal', async () => {
  const zip = new AdmZip();
  zip.addFile('safe.js', Buffer.from('console.log(1);'));
  const entry = zip.getEntries()[0];
  entry.entryName = '../../outside.js';

  await assert.rejects(
    () =>
      ingestZipRepository({
        originalname: 'traversal.zip',
        buffer: zip.toBuffer(),
      }),
    { code: 'ZIP_PATH_TRAVERSAL', statusCode: 400 }
  );
});

test('ZIP: rejects archive containing absolute path or drive-letter entry', async () => {
  const zip = new AdmZip();
  zip.addFile('safe.js', Buffer.from('console.log(1);'));
  zip.getEntries()[0].entryName = '/etc/passwd';

  await assert.rejects(
    () =>
      ingestZipRepository({
        originalname: 'abs.zip',
        buffer: zip.toBuffer(),
      }),
    { code: 'ZIP_PATH_TRAVERSAL', statusCode: 400 }
  );

  const winZip = new AdmZip();
  winZip.addFile('safe.js', Buffer.from('console.log(1);'));
  winZip.getEntries()[0].entryName = 'C:\\Windows\\evil.js';

  await assert.rejects(
    () =>
      ingestZipRepository({
        originalname: 'drive.zip',
        buffer: winZip.toBuffer(),
      }),
    { code: 'ZIP_PATH_TRAVERSAL', statusCode: 400 }
  );
});

test('ZIP: rejects excessive archive entries', async () => {
  const buffer = createSampleZipBuffer([
    ['a.js', '1'],
    ['b.js', '2'],
    ['c.js', '3'],
  ]);

  await assert.rejects(
    () =>
      ingestZipRepository(
        { originalname: 'many.zip', buffer },
        { maxEntries: 2 }
      ),
    { code: 'ZIP_ENTRY_LIMIT_EXCEEDED', statusCode: 413 }
  );
});

test('ZIP: rejects excessive uncompressed size (ZIP bomb protection)', async () => {
  const buffer = createSampleZipBuffer([['large.js', 'x'.repeat(2048)]]);

  await assert.rejects(
    () =>
      ingestZipRepository(
        { originalname: 'bomb.zip', buffer },
        { maxUncompressedBytes: 512 }
      ),
    { code: 'ZIP_UNCOMPRESSED_LIMIT_EXCEEDED', statusCode: 413 }
  );
});

test('ZIP: rejects malformed ZIP archive', async () => {
  const corrupted = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('corrupted-data')]);

  await assert.rejects(
    () =>
      ingestZipRepository({
        originalname: 'corrupt.zip',
        buffer: corrupted,
      }),
    { code: 'MALFORMED_ZIP_ARCHIVE', statusCode: 400 }
  );
});
