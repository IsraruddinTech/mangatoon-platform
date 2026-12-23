export interface GenreArtworkCandidate {
  genreId: number;
  mangaId: number;
  title: string;
  coverUrl: string | null;
  viewsCount: number;
  rating: number;
}

export interface GenreWithCountLike {
  id: number;
  name: string;
  slug: string;
  mangaCount?: number;
  featuredCoverUrl?: string | null;
  featuredTitle?: string | null;
}

export type GenreGroupId =
  | 'action-adventure'
  | 'fantasy-supernatural'
  | 'drama-lifestyle'
  | 'mystery-suspense'
  | 'historical'
  | 'other';

export interface GenreThematicGroupDef {
  id: GenreGroupId;
  title: string;
  slugs: readonly string[];
}

export interface GroupedGenreSection<T extends GenreWithCountLike> {
  id: GenreGroupId;
  title: string;
  genres: T[];
}

/**
 * Semantic genre alias map (UI presentation & query lookup only).
 * Canonical name: "Science Fiction" (slug: "science-fiction").
 * Aliases: "sci-fi", "scifi".
 */
export const GENRE_SLUG_ALIASES: Readonly<Record<string, string>> = {
  'sci-fi': 'science-fiction',
  scifi: 'science-fiction',
};

const ALIAS_SEARCH_TERMS: Readonly<Record<string, readonly string[]>> = {
  'science-fiction': ['sci-fi', 'scifi', 'sci fi'],
};

/**
 * Five UI presentation groups for the Grouped Genre Explorer.
 * Does not modify database schema or manga_genres relationships.
 */
export const GENRE_THEMATIC_GROUPS: readonly GenreThematicGroupDef[] = [
  {
    id: 'action-adventure',
    title: 'Action & Adventure',
    slugs: ['action', 'adventure', 'martial-arts', 'sports'],
  },
  {
    id: 'fantasy-supernatural',
    title: 'Fantasy & Supernatural',
    slugs: ['fantasy', 'isekai', 'reincarnation', 'supernatural', 'science-fiction'],
  },
  {
    id: 'drama-lifestyle',
    title: 'Drama & Lifestyle',
    slugs: ['comedy', 'drama', 'family', 'romance', 'school-life', 'slice-of-life'],
  },
  {
    id: 'mystery-suspense',
    title: 'Mystery & Suspense',
    slugs: ['mystery', 'psychological', 'horror', 'thriller'],
  },
  {
    id: 'historical',
    title: 'Historical',
    slugs: ['historical'],
  },
];

/**
 * Resolves known alias slugs (e.g. "sci-fi") to their canonical database slug ("science-fiction").
 */
export function resolveCanonicalGenreSlug(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  return GENRE_SLUG_ALIASES[normalized] ?? normalized;
}

/**
 * Returns the canonical slug plus any legacy alias slugs so DB lookups remain backwards-compatible.
 */
export function getEquivalentGenreSlugs(slug: string): string[] {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return [];
  const canonical = resolveCanonicalGenreSlug(normalized);
  const result = new Set<string>([canonical, normalized]);
  for (const [alias, target] of Object.entries(GENRE_SLUG_ALIASES)) {
    if (target === canonical) {
      result.add(alias);
    }
  }
  return Array.from(result);
}

/**
 * Sorts genres by actual comic count descending, breaking ties alphabetically.
 */
export function sortGenresByPopularity<T extends GenreWithCountLike>(genres: T[]): T[] {
  return [...genres].sort((a, b) => {
    const countDiff = (b.mangaCount ?? 0) - (a.mangaCount ?? 0);
    if (countDiff !== 0) return countDiff;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Returns up to `limit` popular genres that actually have at least 1 public comic.
 */
export function getPopularGenres<T extends GenreWithCountLike>(genres: T[], limit = 5): T[] {
  return sortGenresByPopularity(genres)
    .filter((g) => (g.mangaCount ?? 0) > 0)
    .slice(0, limit);
}

/**
 * Filters genres client-side by matching name, slug, or known semantic alias (case-insensitive).
 */
export function filterGenresByQuery<T extends GenreWithCountLike>(genres: T[], query: string): T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return genres;
  return genres.filter((g) => {
    const nameMatch = g.name.toLowerCase().includes(normalized);
    const slugLower = g.slug.toLowerCase();
    const slugMatch = slugLower.includes(normalized);
    const aliases = ALIAS_SEARCH_TERMS[slugLower] ?? [];
    const aliasMatch = aliases.some((term) => term.includes(normalized));
    return nameMatch || slugMatch || aliasMatch;
  });
}

/**
 * Organizes database genres into the 5 thematic UI accordion groups.
 * Any unlisted database genre is safely placed inside "Other Genres" so nothing is lost.
 */
export function groupGenresIntoThemes<T extends GenreWithCountLike>(
  genres: T[],
): GroupedGenreSection<T>[] {
  const slugToGroupId = new Map<string, GenreGroupId>();
  for (const def of GENRE_THEMATIC_GROUPS) {
    for (const slug of def.slugs) {
      slugToGroupId.set(slug, def.id);
    }
  }

  const buckets = new Map<GenreGroupId, T[]>();
  for (const def of GENRE_THEMATIC_GROUPS) {
    buckets.set(def.id, []);
  }
  const otherBucket: T[] = [];

  for (const g of genres) {
    const canonical = resolveCanonicalGenreSlug(g.slug);
    const groupId = slugToGroupId.get(canonical);
    if (groupId) {
      buckets.get(groupId)!.push(g);
    } else {
      otherBucket.push(g);
    }
  }

  const result: GroupedGenreSection<T>[] = [];
  for (const def of GENRE_THEMATIC_GROUPS) {
    const items = buckets.get(def.id) ?? [];
    if (items.length === 0) continue;
    items.sort((a, b) => a.name.localeCompare(b.name));
    result.push({
      id: def.id,
      title: def.title,
      genres: items,
    });
  }

  if (otherBucket.length > 0) {
    otherBucket.sort((a, b) => a.name.localeCompare(b.name));
    result.push({
      id: 'other',
      title: 'Other Genres',
      genres: otherBucket,
    });
  }

  return result;
}

/**
 * Picks genuine, genre-matched featured artwork for each genre from actual public comics.
 * Processes genres in popularity order and prefers distinct cover images across genres
 * so the top popular cards don't all repeat the same artwork when alternatives exist.
 */
export function assignFeaturedGenreArtwork<T extends GenreWithCountLike>(
  genres: T[],
  candidates: GenreArtworkCandidate[],
): Array<T & { featuredCoverUrl: string | null; featuredTitle: string | null }> {
  const byGenre = new Map<number, GenreArtworkCandidate[]>();
  const seenPerGenre = new Map<number, Set<number>>();

  for (const item of candidates) {
    const cover = item.coverUrl?.trim();
    if (!cover) continue;
    let seen = seenPerGenre.get(item.genreId);
    if (!seen) {
      seen = new Set<number>();
      seenPerGenre.set(item.genreId, seen);
    }
    if (seen.has(item.mangaId)) continue;
    seen.add(item.mangaId);

    const list = byGenre.get(item.genreId) ?? [];
    list.push({ ...item, coverUrl: cover });
    byGenre.set(item.genreId, list);
  }

  for (const list of byGenre.values()) {
    list.sort((a, b) => {
      if (b.viewsCount !== a.viewsCount) return b.viewsCount - a.viewsCount;
      return b.rating - a.rating;
    });
  }

  const orderedByPop = sortGenresByPopularity(genres);
  const usedCovers = new Set<string>();
  const pickedByGenreId = new Map<number, { coverUrl: string | null; title: string | null }>();

  for (const g of orderedByPop) {
    const options = byGenre.get(g.id) ?? [];
    if (options.length === 0) {
      pickedByGenreId.set(g.id, { coverUrl: null, title: null });
      continue;
    }
    const uniquePick = options.find((opt) => opt.coverUrl && !usedCovers.has(opt.coverUrl));
    const chosen = uniquePick ?? options[0];
    if (chosen.coverUrl) {
      usedCovers.add(chosen.coverUrl);
    }
    pickedByGenreId.set(g.id, {
      coverUrl: chosen.coverUrl,
      title: chosen.title,
    });
  }

  return genres.map((g) => {
    const picked = pickedByGenreId.get(g.id);
    return {
      ...g,
      featuredCoverUrl: picked?.coverUrl ?? null,
      featuredTitle: picked?.title ?? null,
    };
  });
}
