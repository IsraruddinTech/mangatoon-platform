import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampRatingScore,
  computeRatingSummary,
  isSafeInternalPath,
  isValidNotificationType,
  normalizePageNumber,
  normalizeScrollPercent,
  rankPersonalizedComics,
  sanitizePlainText,
  validateReviewContent,
} from './platform.ts';

test('clampRatingScore allows only integers 1 through 5', () => {
  assert.equal(clampRatingScore(1), 1);
  assert.equal(clampRatingScore(5), 5);
  assert.equal(clampRatingScore('4'), 4);
  assert.equal(clampRatingScore(0), null);
  assert.equal(clampRatingScore(6), null);
  assert.equal(clampRatingScore(3.5), null);
  assert.equal(clampRatingScore('bad'), null);
});

test('validateReviewContent strips control chars and enforces length bounds', () => {
  assert.equal(validateReviewContent('terlalu').valid, false);
  const res = validateReviewContent('Cerita sangat\u0000 seru dan\n\n\n\nmenarik!');
  assert.equal(res.valid, true);
  assert.equal(res.value, 'Cerita sangat seru dan\n\nmenarik!');
  assert.equal(sanitizePlainText('a'.repeat(300), 100).length, 100);
});

test('computeRatingSummary calculates exact average and distribution', () => {
  assert.deepEqual(computeRatingSummary([]), {
    average: null,
    count: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  });
  const summary = computeRatingSummary([5, 5, 4, 3, 99, 0]);
  assert.equal(summary.count, 4);
  assert.equal(summary.average, 4.3);
  assert.deepEqual(summary.distribution, { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2 });
});

test('normalizeScrollPercent and normalizePageNumber clamp bounds safely', () => {
  assert.equal(normalizeScrollPercent(-10), 0);
  assert.equal(normalizeScrollPercent(150), 100);
  assert.equal(normalizeScrollPercent(42.36), 42.4);
  assert.equal(normalizeScrollPercent(NaN), 0);
  assert.equal(normalizePageNumber(0), 1);
  assert.equal(normalizePageNumber('12'), 12);
  assert.equal(normalizePageNumber('abc'), 1);
});

test('isSafeInternalPath blocks external and protocol-relative redirects', () => {
  assert.equal(isSafeInternalPath('/comic/one-piece'), '/comic/one-piece');
  assert.equal(isSafeInternalPath('//evil.example/x'), null);
  assert.equal(isSafeInternalPath('https://evil.example'), null);
  assert.equal(isSafeInternalPath('javascript:alert(1)'), null);
  assert.equal(isSafeInternalPath('/a\\b'), null);
});

test('rankPersonalizedComics excludes interacted items and returns honest reasons', () => {
  const catalog = [
    { id: 1, author: 'Oda', rating: 4.8, viewsCount: 100, genres: [{ id: 1, slug: 'action' }] },
    { id: 2, author: 'Oda', rating: 4.5, viewsCount: 50, genres: [{ id: 2, slug: 'comedy' }] },
    { id: 3, author: 'Other', rating: 4.6, viewsCount: 80, genres: [{ id: 1, slug: 'action' }] },
    { id: 4, author: 'Unrelated', rating: 5.0, viewsCount: 999, genres: [{ id: 9, slug: 'sports' }] },
  ];
  const ranked = rankPersonalizedComics({
    catalog,
    preferredGenreIds: [1],
    interactedMangaIds: [1],
    interactedGenreWeights: new Map([[1, 2]]),
    interactedAuthors: new Set(['oda']),
  });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 3);
  assert.equal(ranked[0].recommendationReason, 'Sesuai genre favorit & riwayat bacaan');
  assert.equal(ranked[1].id, 2);
  assert.equal(ranked[1].recommendationReason, 'Dari author yang sama');
});

test('isValidNotificationType restricts allowed types', () => {
  assert.equal(isValidNotificationType('SYSTEM'), true);
  assert.equal(isValidNotificationType('CHAPTER_UPDATE'), true);
  assert.equal(isValidNotificationType('UNKNOWN'), false);
});
