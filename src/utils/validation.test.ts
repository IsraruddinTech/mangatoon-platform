import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCompactNumber,
  isSafeImageUrl,
  isValidComicStatus,
  isValidComicType,
  isValidEmail,
  normalizePageOrder,
  slugify,
  validatePassword,
  validateStrictPageReorder,
} from './validation';
import {
  detectImageMimeFromMagicBytes,
  getSafeUploadContentType,
  isAllowedUploadFile,
  resolveSafeUploadPath,
} from './serverUpload';
import {
  hashPassword,
  resolveSessionSecret,
  safeEqualStrings,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import {
  createImageStorage,
  GcsImageStorage,
  getStorageConfigSummary,
  LocalImageStorage,
} from './storage';

test('email validation accepts valid addresses and rejects malformed ones', () => {
  assert.equal(isValidEmail('reader@mangatoon.id'), true);
  assert.equal(isValidEmail('  Admin.User+1@Example.COM '), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail(''), false);
});

test('password validation requires length >= 8 plus letters and numbers', () => {
  assert.equal(validatePassword('Komik2026!').valid, true);
  assert.equal(validatePassword('short1').valid, false);
  assert.equal(validatePassword('onlyletters').valid, false);
  assert.equal(validatePassword('12345678').valid, false);
});

test('slugify produces clean URL-safe slugs', () => {
  assert.equal(slugify('Crimson Eclipse: Blood Moon'), 'crimson-eclipse-blood-moon');
  assert.equal(slugify('  Tokyo Clockwork #01  '), 'tokyo-clockwork-01');
  assert.equal(slugify(''), 'item');
});

test('comic type and status validators restrict to allowed enums', () => {
  assert.equal(isValidComicType('Manga'), true);
  assert.equal(isValidComicType('Manhwa'), true);
  assert.equal(isValidComicType('Manhua'), true);
  assert.equal(isValidComicType('Novel'), false);

  assert.equal(isValidComicStatus('Ongoing'), true);
  assert.equal(isValidComicStatus('Completed'), true);
  assert.equal(isValidComicStatus('Draft'), false);
});

test('isSafeImageUrl allows safe local/http URLs and blocks javascript/data/traversal', () => {
  assert.equal(isSafeImageUrl('/src/assets/images/cover.jpg'), true);
  assert.equal(isSafeImageUrl('/uploads/abc123.png'), true);
  assert.equal(isSafeImageUrl('/api/demo-pages/crimson-eclipse/1/1.svg'), true);
  assert.equal(isSafeImageUrl('https://cdn.example.com/page.webp'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeImageUrl('/uploads/../../etc/passwd'), false);
});

test('upload MIME and extension allowlists block dangerous file types including SVG and HTML', () => {
  assert.equal(isAllowedUploadFile('image/png', 'page1.png'), true);
  assert.equal(isAllowedUploadFile('image/jpeg', 'cover.JPG'), true);
  assert.equal(isAllowedUploadFile('image/webp', 'panel.webp'), true);
  assert.equal(isAllowedUploadFile('image/gif', 'anim.gif'), true);

  assert.equal(isAllowedUploadFile('image/svg+xml', 'xss.svg'), false);
  assert.equal(isAllowedUploadFile('text/html', 'evil.html'), false);
  assert.equal(isAllowedUploadFile('application/javascript', 'script.js'), false);
  assert.equal(isAllowedUploadFile('image/png', 'shell.php'), false);
  assert.equal(isAllowedUploadFile('text/html', 'fake.png'), false);

  assert.equal(getSafeUploadContentType('img-1.png'), 'image/png');
  assert.equal(getSafeUploadContentType('evil.svg'), null);
  assert.equal(getSafeUploadContentType('evil.html'), null);
});

test('magic byte detection identifies PNG, JPEG, WEBP and rejects plain text/HTML spoofing', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const txt = Buffer.from('<script>alert(1)</script>');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

  assert.deepEqual(detectImageMimeFromMagicBytes(png), { mime: 'image/png', ext: '.png' });
  assert.deepEqual(detectImageMimeFromMagicBytes(jpg), { mime: 'image/jpeg', ext: '.jpg' });
  assert.equal(detectImageMimeFromMagicBytes(txt), null);
  assert.equal(detectImageMimeFromMagicBytes(svg), null);
});

test('resolveSafeUploadPath confines filenames inside upload base directory and enforces image extension', () => {
  assert.ok(resolveSafeUploadPath('/tmp/uploads', 'img-123.png')?.endsWith('/tmp/uploads/img-123.png'));
  assert.equal(resolveSafeUploadPath('/tmp/uploads', '../secret.env'), null);
  assert.equal(resolveSafeUploadPath('/tmp/uploads', 'sub/file.png'), null);
  assert.equal(resolveSafeUploadPath('/tmp/uploads', 'payload.html'), null);
  assert.equal(resolveSafeUploadPath('/tmp/uploads', 'vector.svg'), null);
});

test('normalizePageOrder reorders pages sequentially without losing items', () => {
  const pages = [
    { id: 10, pageNumber: 1 },
    { id: 20, pageNumber: 2 },
    { id: 30, pageNumber: 3 },
  ];
  const reordered = normalizePageOrder(pages, [30, 10]);
  assert.deepEqual(reordered, [
    { id: 30, pageNumber: 1 },
    { id: 10, pageNumber: 2 },
    { id: 20, pageNumber: 3 },
  ]);
});

test('validateStrictPageReorder rejects foreign IDs, duplicates, partial lists, and invalid entries', () => {
  const pages = [
    { id: 10, pageNumber: 1 },
    { id: 20, pageNumber: 2 },
    { id: 30, pageNumber: 3 },
  ];

  const valid = validateStrictPageReorder(pages, [30, 10, 20]);
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.deepEqual(valid.normalized, [
      { id: 30, pageNumber: 1 },
      { id: 10, pageNumber: 2 },
      { id: 20, pageNumber: 3 },
    ]);
  }

  // Foreign chapter page ID injection
  assert.equal(validateStrictPageReorder(pages, [10, 20, 999]).valid, false);
  // Duplicate page ID
  assert.equal(validateStrictPageReorder(pages, [10, 10, 20]).valid, false);
  // Missing page ID (partial list)
  assert.equal(validateStrictPageReorder(pages, [30, 10]).valid, false);
  // Negative / invalid ID
  assert.equal(validateStrictPageReorder(pages, [-1, 20, 30]).valid, false);
  // Empty array
  assert.equal(validateStrictPageReorder(pages, []).valid, false);
});

test('scrypt password hashing and verification work securely', async () => {
  const hash = await hashPassword('SecretPass2026');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(await verifyPassword('SecretPass2026', hash), true);
  assert.equal(await verifyPassword('WrongPass2026', hash), false);
});

test('HMAC session token signs, verifies, and rejects tampering', () => {
  const token = signSessionToken({ sub: 42, email: 'user@mangatoon.id', role: 'USER' });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 42);
  assert.equal(verified.role, 'USER');

  const tampered = `${token.slice(0, -4)}XXXX`;
  assert.equal(verifySessionToken(tampered), null);
});

test('safeEqualStrings compares bootstrap passcodes in constant time', () => {
  assert.equal(safeEqualStrings('passcode-2026', 'passcode-2026'), true);
  assert.equal(safeEqualStrings('passcode-2026', 'passcode-2025'), false);
  assert.equal(safeEqualStrings('short', 'longer-string'), false);
});

test('formatCompactNumber formats counts cleanly', () => {
  assert.equal(formatCompactNumber(850), '850');
  assert.equal(formatCompactNumber(14200), '14.2K');
  assert.equal(formatCompactNumber(1_250_000), '1.3M');
});

test('resolveSessionSecret validates env entropy, allows dev fallback, and fails closed in production', () => {
  const strongEnv = resolveSessionSecret({
    SESSION_SECRET: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4',
  });
  assert.equal(strongEnv.configured, true);
  assert.equal(strongEnv.persistent, true);
  assert.equal(strongEnv.meetsMinEntropy, true);

  const weakEnv = resolveSessionSecret({ SESSION_SECRET: 'too-short' });
  assert.equal(weakEnv.configured, true);
  assert.equal(weakEnv.persistent, true);
  assert.equal(weakEnv.meetsMinEntropy, false);

  const fallback = resolveSessionSecret({});
  assert.equal(fallback.configured, false);
  assert.equal(fallback.persistent, false);
  assert.equal(fallback.meetsMinEntropy, true);
  assert.equal(fallback.secret.length, 64);

  // Production fail-closed policy: missing or short SESSION_SECRET must throw
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production' }),
    /SESSION_SECRET wajib dikonfigurasi/,
  );
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: 'short-secret' }),
    /minimal 32 karakter/,
  );

  const prodStrong = resolveSessionSecret({
    NODE_ENV: 'production',
    SESSION_SECRET: 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f',
  });
  assert.equal(prodStrong.configured, true);
  assert.equal(prodStrong.persistent, true);
  assert.equal(prodStrong.meetsMinEntropy, true);
});

test('LocalImageStorage saves, reads, deletes managed uploads and never touches demo assets', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mangatoon-storage-'));
  try {
    const store = new LocalImageStorage(tmpDir);
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

    const saved = await store.saveImage({
      buffer: pngBytes,
      filename: 'test-cover.png',
      contentType: 'image/png',
    });
    assert.equal(saved.url, '/uploads/test-cover.png');
    assert.equal(saved.provider, 'local');

    const resolved = await store.readImage('test-cover.png');
    assert.ok(resolved);
    assert.equal(resolved.contentType, 'image/png');
    const chunks: Buffer[] = [];
    for await (const chunk of resolved.stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    assert.deepEqual(Buffer.concat(chunks), pngBytes);

    // Demo assets & traversal paths are ignored safely
    assert.equal(store.extractManagedFilename('/src/assets/images/cover.jpg'), null);
    assert.equal(store.extractManagedFilename('/api/demo-pages/crimson-eclipse/1/1.svg'), null);
    assert.equal(store.extractManagedFilename('/uploads/../secret.png'), null);
    assert.equal(await store.deleteByUrl('/src/assets/images/cover.jpg'), false);

    // Managed upload deletes cleanly
    assert.equal(await store.deleteByUrl('/uploads/test-cover.png'), true);
    assert.equal(await store.readImage('test-cover.png'), null);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('GcsImageStorage supports upload, read, replace, and delete while protecting demo assets', async () => {
  const objects = new Map<string, Buffer>();
  const fakeClient = {
    bucket: (bucketName: string) => {
      assert.equal(bucketName, 'mangatoon-prod-bucket');
      return {
        file: (objectKey: string) => ({
          save: async (buf: Buffer) => {
            objects.set(objectKey, Buffer.from(buf));
          },
          exists: async () => [objects.has(objectKey)],
          createReadStream: () => Readable.from(objects.get(objectKey) ?? Buffer.alloc(0)),
          delete: async () => {
            objects.delete(objectKey);
          },
        }),
      };
    },
  };

  const gcsPrivate = new GcsImageStorage({
    bucketName: 'mangatoon-prod-bucket',
    prefix: 'comics/uploads',
    storageClient: fakeClient as unknown as import('@google-cloud/storage').Storage,
  });

  // 1. Upload
  const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 1, 2, 3, 4]);
  const res = await gcsPrivate.saveImage({
    buffer: payload,
    filename: 'page-01.png',
    contentType: 'image/png',
  });
  assert.equal(res.url, '/uploads/page-01.png');
  assert.equal(res.objectKey, 'comics/uploads/page-01.png');
  assert.equal(res.provider, 'gcs');

  // 2. Read
  const streamObj = await gcsPrivate.readImage('page-01.png');
  assert.ok(streamObj);
  assert.equal(streamObj.contentType, 'image/png');
  const readBufs: Buffer[] = [];
  for await (const c of streamObj.stream) readBufs.push(Buffer.from(c));
  assert.deepEqual(Buffer.concat(readBufs), payload);

  // 3. Replace (upload replacement + cleanup previous object)
  const replacedPayload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 9, 8, 7, 6]);
  const replaced = await gcsPrivate.saveImage({
    buffer: replacedPayload,
    filename: 'page-01-v2.png',
    contentType: 'image/png',
  });
  assert.equal(replaced.url, '/uploads/page-01-v2.png');
  assert.equal(await gcsPrivate.deleteByUrl(res.url), true);
  assert.equal(await gcsPrivate.readImage('page-01.png'), null);

  const replacedStream = await gcsPrivate.readImage('page-01-v2.png');
  assert.ok(replacedStream);
  const replacedBufs: Buffer[] = [];
  for await (const c of replacedStream.stream) replacedBufs.push(Buffer.from(c));
  assert.deepEqual(Buffer.concat(replacedBufs), replacedPayload);

  // 4. Delete replacement & protect demo assets
  assert.equal(await gcsPrivate.deleteByUrl(replaced.url), true);
  assert.equal(await gcsPrivate.readImage('page-01-v2.png'), null);
  assert.equal(await gcsPrivate.deleteByUrl('/src/assets/images/cover.jpg'), false);

  // Environment factory selection
  assert.equal(createImageStorage({}).name, 'local');
  assert.equal(createImageStorage({ GCS_BUCKET_NAME: 'my-bucket' }).name, 'gcs');
  assert.deepEqual(getStorageConfigSummary({ GCS_BUCKET_NAME: 'my-bucket' }), {
    provider: 'gcs',
    bucketConfigured: true,
    publicBaseUrlConfigured: false,
  });
});
