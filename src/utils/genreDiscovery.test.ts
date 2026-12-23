import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignFeaturedGenreArtwork,
  filterGenresByQuery,
  getEquivalentGenreSlugs,
  getPopularGenres,
  groupGenresIntoThemes,
  resolveCanonicalGenreSlug,
  sortGenresByPopularity,
} from './genreDiscovery.ts';

describe('genreDiscovery utilities', () => {
  const sampleGenres = [
    { id: 1, name: 'Romance', slug: 'romance', mangaCount: 4 },
    { id: 2, name: 'Action', slug: 'action', mangaCount: 16 },
    { id: 3, name: 'Empty Genre', slug: 'empty-genre', mangaCount: 0 },
    { id: 4, name: 'Fantasy', slug: 'fantasy', mangaCount: 10 },
    { id: 5, name: 'Adventure', slug: 'adventure', mangaCount: 15 },
    { id: 6, name: 'Supernatural', slug: 'supernatural', mangaCount: 9 },
    { id: 7, name: 'Drama', slug: 'drama', mangaCount: 9 },
    { id: 8, name: 'Science Fiction', slug: 'science-fiction', mangaCount: 1 },
    { id: 9, name: 'Historical', slug: 'historical', mangaCount: 3 },
    { id: 10, name: 'Mystery', slug: 'mystery', mangaCount: 4 },
  ];

  it('sorts genres by actual comic count descending with alphabetical tie-break', () => {
    const sorted = sortGenresByPopularity(sampleGenres);
    assert.deepEqual(
      sorted.slice(0, 5).map((g) => g.slug),
      ['action', 'adventure', 'fantasy', 'drama', 'supernatural'],
    );
  });

  it('returns top 5 popular genres excluding zero-comic genres', () => {
    const popular = getPopularGenres(sampleGenres, 5);
    assert.equal(popular.length, 5);
    assert.deepEqual(
      popular.map((g) => g.slug),
      ['action', 'adventure', 'fantasy', 'drama', 'supernatural'],
    );
  });

  it('resolves Sci-Fi alias to canonical Science Fiction slug', () => {
    assert.equal(resolveCanonicalGenreSlug('sci-fi'), 'science-fiction');
    assert.equal(resolveCanonicalGenreSlug('SCIFI'), 'science-fiction');
    assert.equal(resolveCanonicalGenreSlug('action'), 'action');
    assert.deepEqual(
      new Set(getEquivalentGenreSlugs('sci-fi')),
      new Set(['science-fiction', 'sci-fi', 'scifi']),
    );
  });

  it('filters genres by name, slug, or canonical alias case-insensitively', () => {
    assert.deepEqual(
      filterGenresByQuery(sampleGenres, 'FANT').map((g) => g.slug),
      ['fantasy'],
    );
    assert.deepEqual(
      filterGenresByQuery(sampleGenres, 'sci-fi').map((g) => g.slug),
      ['science-fiction'],
    );
    assert.deepEqual(
      filterGenresByQuery(sampleGenres, 'empty-').map((g) => g.slug),
      ['empty-genre'],
    );
    assert.equal(filterGenresByQuery(sampleGenres, 'nonexistent').length, 0);
  });

  it('groups genres into the 5 thematic buckets and places unlisted genres in Other Genres', () => {
    const grouped = groupGenresIntoThemes(sampleGenres);
    const byId = new Map(grouped.map((g) => [g.id, g]));

    assert.deepEqual(
      byId.get('action-adventure')?.genres.map((g) => g.slug),
      ['action', 'adventure'],
    );
    assert.deepEqual(
      byId.get('fantasy-supernatural')?.genres.map((g) => g.slug),
      ['fantasy', 'science-fiction', 'supernatural'],
    );
    assert.deepEqual(
      byId.get('drama-lifestyle')?.genres.map((g) => g.slug),
      ['drama', 'romance'],
    );
    assert.deepEqual(
      byId.get('mystery-suspense')?.genres.map((g) => g.slug),
      ['mystery'],
    );
    assert.deepEqual(
      byId.get('historical')?.genres.map((g) => g.slug),
      ['historical'],
    );
    assert.deepEqual(
      byId.get('other')?.genres.map((g) => g.slug),
      ['empty-genre'],
    );
  });

  it('assigns distinct real genre-matched artwork across top popular genres when alternatives exist', () => {
    const enriched = assignFeaturedGenreArtwork(
      [
        { id: 1, name: 'Action', slug: 'action', mangaCount: 2 },
        { id: 2, name: 'Adventure', slug: 'adventure', mangaCount: 2 },
        { id: 3, name: 'Empty', slug: 'empty', mangaCount: 0 },
      ],
      [
        { genreId: 1, mangaId: 10, title: 'Top A', coverUrl: '/a.jpg', viewsCount: 500, rating: 4.9 },
        { genreId: 1, mangaId: 11, title: 'Top B', coverUrl: '/b.jpg', viewsCount: 300, rating: 4.5 },
        { genreId: 2, mangaId: 10, title: 'Top A', coverUrl: '/a.jpg', viewsCount: 500, rating: 4.9 },
        { genreId: 2, mangaId: 11, title: 'Top B', coverUrl: '/b.jpg', viewsCount: 300, rating: 4.5 },
      ],
    );

    assert.equal(enriched.find((g) => g.slug === 'action')?.featuredCoverUrl, '/a.jpg');
    assert.equal(enriched.find((g) => g.slug === 'adventure')?.featuredCoverUrl, '/b.jpg');
    assert.equal(enriched.find((g) => g.slug === 'empty')?.featuredCoverUrl, null);
  });
});
