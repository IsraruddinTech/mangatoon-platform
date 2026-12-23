import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMangaDexCoverUrls,
  CANONICAL_GENRES,
  cleanMangaDexDescription,
  CURATED_TARGET_CATALOG,
  extractMangaDexTitles,
  isValidMangaDexId,
  mapMangaDexLanguageToTypeAndCountry,
  mapMangaDexPayload,
  mapMangaDexStatus,
  mergeWithManualOverrides,
  normalizeGenreNames,
  normalizeMangaDexFeedChapters,
  serializeManualOverrideFields,
} from './catalogMapper';

test('CURATED_TARGET_CATALOG contains exactly 18 verified titles (6 Manga, 6 Manhwa, 6 Manhua)', () => {
  assert.equal(CURATED_TARGET_CATALOG.length, 18);
  assert.equal(CURATED_TARGET_CATALOG.filter((c) => c.expectedType === 'Manga').length, 6);
  assert.equal(CURATED_TARGET_CATALOG.filter((c) => c.expectedType === 'Manhwa').length, 6);
  assert.equal(CURATED_TARGET_CATALOG.filter((c) => c.expectedType === 'Manhua').length, 6);
  for (const item of CURATED_TARGET_CATALOG) {
    assert.equal(isValidMangaDexId(item.mangadexId), true, `Invalid UUID for ${item.targetTitle}`);
  }
});

test('mapMangaDexLanguageToTypeAndCountry maps ja/ko/zh correctly without inventing country', () => {
  assert.deepEqual(mapMangaDexLanguageToTypeAndCountry('ja'), {
    type: 'Manga',
    countryOfOrigin: 'Japan',
  });
  assert.deepEqual(mapMangaDexLanguageToTypeAndCountry('ko'), {
    type: 'Manhwa',
    countryOfOrigin: 'South Korea',
  });
  assert.deepEqual(mapMangaDexLanguageToTypeAndCountry('zh'), {
    type: 'Manhua',
    countryOfOrigin: 'China',
  });
  assert.deepEqual(mapMangaDexLanguageToTypeAndCountry('zh-hk'), {
    type: 'Manhua',
    countryOfOrigin: 'China',
  });
  assert.deepEqual(mapMangaDexLanguageToTypeAndCountry('fr'), {
    type: 'Manga',
    countryOfOrigin: null,
  });
});

test('mapMangaDexStatus maps API statuses accurately', () => {
  assert.equal(mapMangaDexStatus('ongoing'), 'Ongoing');
  assert.equal(mapMangaDexStatus('completed'), 'Completed');
  assert.equal(mapMangaDexStatus('hiatus'), 'Hiatus');
  assert.equal(mapMangaDexStatus('cancelled'), 'Cancelled');
});

test('buildMangaDexCoverUrls builds 512px thumbnail URL and rejects unsafe filenames', () => {
  const validId = 'a1c7c817-4e59-43b7-9365-09675a149a6f';
  const result = buildMangaDexCoverUrls(validId, '5d86f87d.jpg');
  assert.deepEqual(result, {
    coverSourceUrl: `https://uploads.mangadex.org/covers/${validId}/5d86f87d.jpg`,
    coverUrl: `https://uploads.mangadex.org/covers/${validId}/5d86f87d.jpg.512.jpg`,
  });
  assert.equal(buildMangaDexCoverUrls('bad-id', 'cover.jpg'), null);
  assert.equal(buildMangaDexCoverUrls(validId, '../secret.jpg'), null);
  assert.equal(buildMangaDexCoverUrls(validId, null), null);
});

test('extractMangaDexTitles prefers English title and collects unique altTitles', () => {
  const extracted = extractMangaDexTitles(
    {
      title: { 'ja-ro': 'One Piece' },
      altTitles: [{ en: 'One Piece' }, { ja: 'ワンピース' }, { 'ja-ro': 'One Piece' }],
    },
    'One Piece',
  );
  assert.equal(extracted.title, 'One Piece');
  assert.equal(extracted.alternativeTitle, 'ワンピース');
});

test('cleanMangaDexDescription strips markdown links and dividers cleanly', () => {
  const cleaned = cleanMangaDexDescription(
    'Epic story about **pirates**.\n---\nSee [Official](https://example.com).',
  );
  assert.equal(cleaned, 'Epic story about pirates.\n\nSee Official.');
  assert.equal(cleanMangaDexDescription('   '), null);
});

test('mapMangaDexPayload marks missing cover as NEEDS_REVIEW and leaves absent metadata null', () => {
  const mapped = mapMangaDexPayload({
    id: 'a1c7c817-4e59-43b7-9365-09675a149a6f',
    attributes: {
      title: { en: 'Sample Work' },
      originalLanguage: 'ja',
      status: 'ongoing',
      year: null,
    },
    relationships: [],
  });
  assert.equal(mapped.coverUrl, null);
  assert.equal(mapped.author, null);
  assert.equal(mapped.artist, null);
  assert.equal(mapped.synopsis, null);
  assert.equal(mapped.publicationYear, null);
  assert.equal(mapped.importStatus, 'NEEDS_REVIEW');
});

test('normalizeMangaDexFeedChapters deduplicates and prefers official external links with attribution', () => {
  const chs = normalizeMangaDexFeedChapters([
    {
      id: '11111111-1111-4111-8111-111111111111',
      attributes: {
        chapter: '10',
        title: 'Mirror Copy',
        publishAt: '2026-01-01T00:00:00Z',
      },
      relationships: [{ id: 'g1', type: 'scanlation_group', attributes: { name: 'Scan Group A' } }],
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      attributes: {
        chapter: '10',
        title: 'Official Release',
        externalUrl: 'https://mangaplus.shueisha.co.jp/viewer/123',
        publishAt: '2026-01-01T00:00:00Z',
      },
      relationships: [{ id: 'g2', type: 'scanlation_group', attributes: { name: 'MANGA Plus' } }],
    },
  ]);
  assert.equal(chs.length, 1);
  assert.equal(chs[0].externalUrl, 'https://mangaplus.shueisha.co.jp/viewer/123');
  assert.equal(chs[0].scanlationGroup, 'MANGA Plus');
  assert.equal(chs[0].readMode, 'external');
});

test('mergeWithManualOverrides preserves admin-locked fields while syncing unlocked fields', () => {
  const locked = serializeManualOverrideFields(['synopsis', 'title']);
  const patch = mergeWithManualOverrides(
    { title: 'Admin Title', synopsis: 'Admin Synopsis', status: 'Ongoing' },
    { title: 'API Title', synopsis: 'API Synopsis', status: 'Completed' },
    locked,
  );
  assert.equal('title' in patch, false);
  assert.equal('synopsis' in patch, false);
  assert.equal(patch.status, 'Completed');
});

test('normalizeGenreNames normalizes aliases, deduplicates, and rejects non-canonical micro-themes like Animals', () => {
  const normalized = normalizeGenreNames([
    'Action-Adventure',
    'Sci-Fi',
    'Science Fiction',
    'Animals',
    'Monsters',
    'Harem',
    'Boys\' Love',
    'Wuxia',
    'Family',
    'School',
    'Mystery',
    'Comedy',
    'comedy',
  ]);
  assert.deepEqual(normalized, [
    'Action',
    'Adventure',
    'Science Fiction',
    'Family',
    'School Life',
    'Mystery',
    'Comedy',
  ]);
});

test('CURATED_TARGET_CATALOG uses only canonical genres and never assigns Animals', () => {
  const canonicalSet = new Set<string>(CANONICAL_GENRES);
  for (const item of CURATED_TARGET_CATALOG) {
    assert.ok(item.curatedGenres.length > 0, `Missing curated genres for ${item.targetTitle}`);
    for (const g of item.curatedGenres) {
      assert.equal(
        canonicalSet.has(g),
        true,
        `Non-canonical genre "${g}" on ${item.targetTitle}`,
      );
      assert.notEqual(g, 'Animals');
    }
  }
});

test('mapMangaDexPayload applies official VIZ Media metadata, genres, and Vol. 1 cover for SPY x FAMILY', () => {
  const mapped = mapMangaDexPayload({
    id: '6b958848-c885-4735-9201-12ee77abcb3c',
    attributes: {
      title: { 'ja-ro': 'SPY×FAMILY' },
      originalLanguage: 'ja',
      status: 'ongoing',
      year: 2019,
      tags: [
        { id: 't1', attributes: { group: 'theme', name: { en: 'Animals' } } },
        { id: 't2', attributes: { group: 'theme', name: { en: 'Martial Arts' } } },
        { id: 't3', attributes: { group: 'genre', name: { en: 'Action' } } },
        { id: 't4', attributes: { group: 'genre', name: { en: 'Comedy' } } },
      ],
    },
    relationships: [
      { id: 'a1', type: 'author', attributes: { name: 'Endou Tatsuya' } },
      { id: 'c1', type: 'cover_art', attributes: { fileName: 'latest.jpg' } },
    ],
  });

  assert.equal(mapped.title, 'SPY x FAMILY');
  assert.equal(mapped.author, 'Tatsuya Endo');
  assert.equal(mapped.type, 'Manga');
  assert.equal(
    mapped.coverUrl,
    'https://dw9to29mmj727.cloudfront.net/products/1974715469.jpg',
  );
  assert.equal(
    mapped.coverSourceUrl,
    'https://www.viz.com/manga-books/manga/spy-x-family-volume-1/product/6302',
  );
  assert.equal(mapped.officialUrl, 'https://www.viz.com/spy-x-family');
  assert.ok(mapped.coverAttribution?.includes('VIZ Media'));
  assert.deepEqual(mapped.genreNames, [
    'Action',
    'Adventure',
    'Comedy',
    'Family',
    'Mystery',
    'School Life',
  ]);
  assert.equal(mapped.genreNames.includes('Animals'), false);
});

