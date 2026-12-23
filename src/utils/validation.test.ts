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
  buildClearSessionCookie,
  buildSessionCookie,
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  safeEqualStrings,
  verifyPassword,
} from './crypto';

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

test('opaque session tokens generate unique 256-bit values and hash deterministically with SHA-256', () => {
  const tokenA = generateOpaqueToken();
  const tokenB = generateOpaqueToken();
  assert.ok(tokenA.length >= 40);
  assert.notEqual(tokenA, tokenB);
  const hashA1 = hashOpaqueToken(tokenA);
  const hashA2 = hashOpaqueToken(tokenA);
  assert.equal(hashA1, hashA2);
  assert.equal(hashA1.length, 64);
  assert.notEqual(hashA1, hashOpaqueToken(tokenB));
});

test('safeEqualStrings compares setup tokens in constant time', () => {
  assert.equal(safeEqualStrings('setup-token-2026', 'setup-token-2026'), true);
  assert.equal(safeEqualStrings('setup-token-2026', 'setup-token-2025'), false);
  assert.equal(safeEqualStrings('short', 'longer-string'), false);
});

test('formatCompactNumber formats counts cleanly', () => {
  assert.equal(formatCompactNumber(850), '850');
  assert.equal(formatCompactNumber(14200), '14.2K');
  assert.equal(formatCompactNumber(1_250_000), '1.3M');
});

test('buildSessionCookie uses SameSite=Lax on Vercel/production and SameSite=None; Partitioned in dev preview', () => {
  const vercelCookie = buildSessionCookie('tok123', { VERCEL: '1' });
  assert.ok(vercelCookie.includes('HttpOnly'));
  assert.ok(vercelCookie.includes('Secure'));
  assert.ok(vercelCookie.includes('SameSite=Lax'));
  assert.ok(vercelCookie.includes('Path=/'));

  const prodCookie = buildSessionCookie('tok123', { NODE_ENV: 'production' });
  assert.ok(prodCookie.includes('SameSite=Lax'));

  const devIframeCookie = buildSessionCookie('tok123', { NODE_ENV: 'development' });
  assert.ok(devIframeCookie.includes('SameSite=None; Partitioned'));

  const clearVercel = buildClearSessionCookie({ VERCEL: '1' });
  assert.ok(clearVercel.includes('Max-Age=0'));
  assert.ok(clearVercel.includes('SameSite=Lax'));
});
