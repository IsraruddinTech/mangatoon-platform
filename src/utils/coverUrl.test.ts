import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidMangaDexCoverFileName,
  parseMangaDexCoverUrl,
  resolveDisplayCoverUrl,
  resolveOriginalCoverUrl,
} from './coverUrl.ts';

test('parseMangaDexCoverUrl parses valid jpg and png 512px MangaDex cover URLs', () => {
  const jpgUrl =
    'https://uploads.mangadex.org/covers/32d76d19-8a05-4db0-9fc2-e0b0648fe9d0/e90bdc47-c8b9-4df7-b2c0-17641b645ee1.jpg.512.jpg';
  const parsedJpg = parseMangaDexCoverUrl(jpgUrl);
  assert.ok(parsedJpg);
  assert.equal(parsedJpg.mangaId, '32d76d19-8a05-4db0-9fc2-e0b0648fe9d0');
  assert.equal(parsedJpg.fileName, 'e90bdc47-c8b9-4df7-b2c0-17641b645ee1.jpg.512.jpg');
  assert.equal(
    parsedJpg.proxyUrl,
    '/api/images/mangadex-cover/32d76d19-8a05-4db0-9fc2-e0b0648fe9d0/e90bdc47-c8b9-4df7-b2c0-17641b645ee1.jpg.512.jpg',
  );

  const pngUrl =
    'https://uploads.mangadex.org/covers/b1461071-bfbb-43e7-a5b6-a7ba5904649f/d175e74d-4ab7-47f4-8196-371aa51d8c2d.png.512.jpg';
  const parsedPng = parseMangaDexCoverUrl(pngUrl);
  assert.ok(parsedPng);
  assert.equal(parsedPng.fileName, 'd175e74d-4ab7-47f4-8196-371aa51d8c2d.png.512.jpg');
});

test('parseMangaDexCoverUrl rejects unsafe or non-MangaDex URLs', () => {
  assert.equal(
    parseMangaDexCoverUrl('https://uploads.mangadex.org/covers/not-a-uuid/cover.jpg.512.jpg'),
    null,
  );
  assert.equal(
    parseMangaDexCoverUrl(
      'https://uploads.mangadex.org/covers/32d76d19-8a05-4db0-9fc2-e0b0648fe9d0/../secret.jpg',
    ),
    null,
  );
  assert.equal(
    parseMangaDexCoverUrl('https://evil.example/covers/32d76d19-8a05-4db0-9fc2-e0b0648fe9d0/a.jpg'),
    null,
  );
  assert.equal(isValidMangaDexCoverFileName('cover.svg'), false);
  assert.equal(isValidMangaDexCoverFileName('a/b.jpg'), false);
  assert.equal(isValidMangaDexCoverFileName('..hidden.jpg'), false);
});

test('resolveDisplayCoverUrl routes MangaDex covers through proxy and keeps Smithsonian/local URLs unchanged', () => {
  assert.equal(
    resolveDisplayCoverUrl(
      'https://uploads.mangadex.org/covers/a1c7c817-4e59-43b7-9365-09675a149a6f/5d86f87d-c96b-492b-a184-1aa775b3a1a3.jpg.512.jpg',
    ),
    '/api/images/mangadex-cover/a1c7c817-4e59-43b7-9365-09675a149a6f/5d86f87d-c96b-492b-a184-1aa775b3a1a3.jpg.512.jpg',
  );
  assert.equal(
    resolveDisplayCoverUrl(
      'https://library.si.edu/sites/default/files/books/covers/denshinkaishuhov14katsa_cover.jpg',
    ),
    'https://library.si.edu/sites/default/files/books/covers/denshinkaishuhov14katsa_cover.jpg',
  );
  assert.equal(resolveDisplayCoverUrl('/uploads/local.png'), '/uploads/local.png');
  assert.equal(resolveDisplayCoverUrl(null), null);
  assert.equal(resolveDisplayCoverUrl('   '), null);
});

test('resolveOriginalCoverUrl strips MangaDex thumbnail suffix for full-res hero backgrounds', () => {
  assert.equal(
    resolveOriginalCoverUrl(
      'https://uploads.mangadex.org/covers/a1c7c817-4e59-43b7-9365-09675a149a6f/5d86f87d-c96b-492b-a184-1aa775b3a1a3.jpg.512.jpg',
    ),
    '/api/images/mangadex-cover/a1c7c817-4e59-43b7-9365-09675a149a6f/5d86f87d-c96b-492b-a184-1aa775b3a1a3.jpg',
  );
  assert.equal(
    resolveOriginalCoverUrl(
      'https://uploads.mangadex.org/covers/b1461071-bfbb-43e7-a5b6-a7ba5904649f/d175e74d-4ab7-47f4-8196-371aa51d8c2d.png.256.jpg',
    ),
    '/api/images/mangadex-cover/b1461071-bfbb-43e7-a5b6-a7ba5904649f/d175e74d-4ab7-47f4-8196-371aa51d8c2d.png',
  );
  assert.equal(
    resolveOriginalCoverUrl('https://dw9to29mmj727.cloudfront.net/products/1974715469.jpg'),
    'https://dw9to29mmj727.cloudfront.net/products/1974715469.jpg',
  );
  assert.equal(resolveOriginalCoverUrl(null), null);
});
