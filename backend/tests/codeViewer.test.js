import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import {
  cleanupIngestionSession,
  createIngestionSession,
} from '../src/services/sessionStore.js';

async function withServerAndSession(fn) {
  const session = await createIngestionSession({ name: 'viewer-test', source: 'zip' });
  await fs.mkdir(path.join(session.tempDir, 'src'), { recursive: true });
  await fs.mkdir(path.join(session.tempDir, 'node_modules', 'pkg'), { recursive: true });

  const sampleLines = Array.from({ length: 40 }, (_, i) => `export const line${i + 1} = ${i + 1};`);
  await fs.writeFile(path.join(session.tempDir, 'src/sample.js'), sampleLines.join('\n'), 'utf8');
  await fs.writeFile(path.join(session.tempDir, '.env'), 'SECRET=topsecret123', 'utf8');
  await fs.writeFile(path.join(session.tempDir, 'node_modules/pkg/index.js'), 'module.exports = {};', 'utf8');
  await fs.writeFile(path.join(session.tempDir, 'src/image.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // Oversized file (> 1 MB)
  await fs.writeFile(path.join(session.tempDir, 'src/huge.js'), 'a'.repeat(1024 * 1024 + 50), 'utf8');

  // Long file (> 300 lines) for response-window capping
  const longLines = Array.from({ length: 400 }, (_, i) => `// line ${i + 1}`);
  await fs.writeFile(path.join(session.tempDir, 'src/long.js'), longLines.join('\n'), 'utf8');

  const app = createApp();
  const server = app.listen(0);
  try {
    const { port } = server.address();
    await fn(`http://127.0.0.1:${port}`, session);
  } finally {
    await cleanupIngestionSession(session.id);
    await new Promise((r) => server.close(r));
  }
}

test('Code Viewer API: retrieves valid source files, exact line ranges, and truncates long files', async () => {
  await withServerAndSession(async (base, session) => {
    const res = await fetch(
      `${base}/api/repos/${session.id}/files/content?path=src/sample.js&startLine=5&endLine=10`
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.file.filePath, 'src/sample.js');
    assert.equal(body.file.readOnly, true);
    assert.equal(body.file.startLine, 5);
    assert.equal(body.file.endLine, 10);
    assert.equal(body.file.totalLines, 40);
    assert.equal(body.file.lines.length, 6);
    assert.equal(body.file.lines[0].number, 5);
    assert.equal(body.file.lines[0].content, 'export const line5 = 5;');

    const longRes = await fetch(`${base}/api/repos/${session.id}/files/content?path=src/long.js`);
    assert.equal(longRes.status, 200);
    const longBody = await longRes.json();
    assert.equal(longBody.file.truncated, true);
    assert.equal(longBody.file.lines.length, 300);
    assert.equal(longBody.file.totalLines, 400);
  });
});

test('Code Viewer API: enforces session isolation, missing files, and invalid line ranges', async () => {
  await withServerAndSession(async (base, session) => {
    const badSession = await fetch(`${base}/api/repos/no-such-session/files/content?path=src/sample.js`);
    assert.equal(badSession.status, 404);
    assert.equal((await badSession.json()).code, 'SESSION_NOT_FOUND');

    const missingFile = await fetch(`${base}/api/repos/${session.id}/files/content?path=src/nope.js`);
    assert.equal(missingFile.status, 404);
    assert.equal((await missingFile.json()).code, 'FILE_NOT_FOUND');

    const badRange = await fetch(
      `${base}/api/repos/${session.id}/files/content?path=src/sample.js&startLine=20&endLine=5`
    );
    assert.equal(badRange.status, 400);
    assert.equal((await badRange.json()).code, 'INVALID_LINE_RANGE');

    const alphaLine = await fetch(
      `${base}/api/repos/${session.id}/files/content?path=src/sample.js&startLine=abc`
    );
    assert.equal(alphaLine.status, 400);
  });
});

test('Code Viewer API: blocks path traversal, absolute paths, excluded dirs, secrets, binaries, and oversized files', async () => {
  await withServerAndSession(async (base, session) => {
    const traversal = await fetch(`${base}/api/repos/${session.id}/files/content?path=../../etc/passwd`);
    assert.equal(traversal.status, 403);
    assert.equal((await traversal.json()).code, 'PATH_TRAVERSAL_BLOCKED');

    const abs = await fetch(`${base}/api/repos/${session.id}/files/content?path=/etc/passwd`);
    assert.equal(abs.status, 403);

    const winDrive = await fetch(`${base}/api/repos/${session.id}/files/content?path=C:/Windows/win.ini`);
    assert.equal(winDrive.status, 403);

    const excluded = await fetch(`${base}/api/repos/${session.id}/files/content?path=node_modules/pkg/index.js`);
    assert.equal(excluded.status, 403);
    assert.equal((await excluded.json()).code, 'EXCLUDED_FILE_FORBIDDEN');

    const envFile = await fetch(`${base}/api/repos/${session.id}/files/content?path=.env`);
    assert.equal(envFile.status, 403);
    assert.equal((await envFile.json()).code, 'SENSITIVE_FILE_FORBIDDEN');
    assert.equal(JSON.stringify(await (await fetch(`${base}/api/repos/${session.id}/files/content?path=.env`)).json()).includes('topsecret123'), false);

    const binary = await fetch(`${base}/api/repos/${session.id}/files/content?path=src/image.png`);
    assert.equal(binary.status, 415);
    assert.equal((await binary.json()).code, 'UNSUPPORTED_FILE_TYPE');

    const huge = await fetch(`${base}/api/repos/${session.id}/files/content?path=src/huge.js`);
    assert.equal(huge.status, 413);
    assert.equal((await huge.json()).code, 'FILE_TOO_LARGE');

    // Read-only: POST/PUT/DELETE are not registered
    const writeAttempt = await fetch(`${base}/api/repos/${session.id}/files/content?path=src/sample.js`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'overwrite' }),
    });
    assert.equal(writeAttempt.status, 404);
  });
});

test('Code Viewer Security: blocks encoded traversal, null bytes, UNC/backslash/ADS paths, and symlink escapes', async () => {
  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-outside-secret-'));
  const outsideFile = path.join(outsideDir, 'secret.js');
  await fs.writeFile(outsideFile, 'export const leaked = "NOPE";', 'utf8');

  try {
    await withServerAndSession(async (base, session) => {
      // Double-encoded traversal & encoded null bytes
      const doubleEnc = await fetch(
        `${base}/api/repos/${session.id}/files/content?path=%252e%252e%252f%252e%252e%252fetc%252fpasswd`
      );
      assert.equal(doubleEnc.status, 403);
      assert.equal((await doubleEnc.json()).code, 'PATH_TRAVERSAL_BLOCKED');

      const nullEnc = await fetch(
        `${base}/api/repos/${session.id}/files/content?path=src/sample.js%00.png`
      );
      assert.equal(nullEnc.status, 400);

      // Windows backslash traversal, UNC path, and alternate data stream
      const winTrav = await fetch(
        `${base}/api/repos/${session.id}/files/content?path=src\\..\\..\\etc\\passwd`
      );
      assert.equal(winTrav.status, 403);

      const unc = await fetch(
        `${base}/api/repos/${session.id}/files/content?path=\\\\server\\share\\file.js`
      );
      assert.equal(unc.status, 403);

      const ads = await fetch(
        `${base}/api/repos/${session.id}/files/content?path=src/sample.js:stream`
      );
      assert.equal(ads.status, 403);

      // Intermediate directory symlink & file symlink pointing outside repo
      let symlinkCreated = false;
      const linkDir = path.join(session.tempDir, 'src', 'escape-dir');
      const linkFile = path.join(session.tempDir, 'src', 'escape-file.js');
      try {
        await fs.symlink(outsideDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
        await fs.symlink(outsideFile, linkFile, 'file');
        symlinkCreated = true;
      } catch {
        // Windows without Developer Mode/elevated privileges may reject file symlinks
      }

      if (symlinkCreated) {
        const dirEscape = await fetch(
          `${base}/api/repos/${session.id}/files/content?path=src/escape-dir/secret.js`
        );
        assert.equal(dirEscape.status, 403);
        assert.equal((await dirEscape.json()).code, 'SYMLINK_FORBIDDEN');

        const fileEscape = await fetch(
          `${base}/api/repos/${session.id}/files/content?path=src/escape-file.js`
        );
        assert.equal(fileEscape.status, 403);
        assert.equal((await fileEscape.json()).code, 'SYMLINK_FORBIDDEN');
      } else {
        // Always test junction directory symlink on Windows if dir symlink works
        let dirLinkCreated = false;
        try {
          await fs.symlink(outsideDir, linkDir, 'junction');
          dirLinkCreated = true;
        } catch {
          dirLinkCreated = false;
        }
        if (dirLinkCreated) {
          const dirEscape = await fetch(
            `${base}/api/repos/${session.id}/files/content?path=src/escape-dir/secret.js`
          );
          assert.equal(dirEscape.status, 403);
          assert.equal((await dirEscape.json()).code, 'SYMLINK_FORBIDDEN');
        }
      }
    });
  } finally {
    await fs.rm(outsideDir, { recursive: true, force: true });
  }
});
