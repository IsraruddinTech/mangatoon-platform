import {
  type ComicStatus,
  type ComicType,
  type ImportStatus,
  isSafeExternalUrl,
  slugify,
} from './validation.ts';

export const CANONICAL_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Romance',
  'Slice of Life',
  'Mystery',
  'Psychological',
  'Supernatural',
  'Sports',
  'School Life',
  'Family',
  'Martial Arts',
  'Historical',
  'Horror',
  'Science Fiction',
  'Thriller',
  'Isekai',
  'Reincarnation',
] as const;

export type CanonicalGenre = (typeof CANONICAL_GENRES)[number];

const CANONICAL_GENRE_BY_SLUG = new Map<string, CanonicalGenre>(
  CANONICAL_GENRES.map((name) => [slugify(name), name]),
);

const APPROVED_THEME_SLUGS = new Set<string>([
  'supernatural',
  'school-life',
  'martial-arts',
  'reincarnation',
]);

const GENRE_ALIAS_MAP = new Map<string, CanonicalGenre[]>([
  ['sci-fi', ['Science Fiction']],
  ['sci fi', ['Science Fiction']],
  ['scifi', ['Science Fiction']],
  ['science-fiction', ['Science Fiction']],
  ['action-adventure', ['Action', 'Adventure']],
  ['slice-of-life', ['Slice of Life']],
  ['school', ['School Life']],
]);

export function normalizeGenreNames(rawNames: readonly string[]): CanonicalGenre[] {
  const seen = new Set<string>();
  const result: CanonicalGenre[] = [];

  for (const raw of rawNames) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const lowerSlug = slugify(trimmed);
    const aliasMatch =
      GENRE_ALIAS_MAP.get(trimmed.toLowerCase()) ?? GENRE_ALIAS_MAP.get(lowerSlug);
    if (aliasMatch) {
      for (const mapped of aliasMatch) {
        const key = slugify(mapped);
        if (!seen.has(key)) {
          seen.add(key);
          result.push(mapped);
        }
      }
      continue;
    }

    const canonical = CANONICAL_GENRE_BY_SLUG.get(lowerSlug);
    if (canonical && !seen.has(lowerSlug)) {
      seen.add(lowerSlug);
      result.push(canonical);
    }
  }

  return result;
}

export interface CuratedTargetComic {
  targetTitle: string;
  expectedType: ComicType;
  expectedLang: 'ja' | 'ko' | 'zh';
  mangadexId: string;
  isFeatured?: boolean;
  isRecommended?: boolean;
  curatedGenres: readonly CanonicalGenre[];
  officialOverrides?: {
    title?: string;
    alternativeTitle?: string;
    author?: string;
    artist?: string;
    coverUrl?: string;
    coverSourceUrl?: string;
    officialUrl?: string;
    attribution?: string;
    coverAttribution?: string;
  };
}

// 18 verified target titles (6 Manga, 6 Manhwa, 6 Manhua) with normalized canonical genres
export const CURATED_TARGET_CATALOG: readonly CuratedTargetComic[] = [
  // A. MANGA — JAPAN (6)
  {
    targetTitle: 'One Piece',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: 'a1c7c817-4e59-43b7-9365-09675a149a6f',
    isFeatured: true,
    isRecommended: true,
    curatedGenres: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Science Fiction'],
  },
  {
    targetTitle: 'Berserk',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: '801513ba-a712-498c-8f57-cae55b38cc92',
    isRecommended: true,
    curatedGenres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Horror', 'Psychological'],
  },
  {
    targetTitle: 'Chainsaw Man',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: 'a77742b1-befd-49a4-bff5-1ad4e6b0ef7b',
    isRecommended: true,
    curatedGenres: ['Action', 'Comedy', 'Horror', 'Supernatural'],
  },
  {
    targetTitle: 'Jujutsu Kaisen',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: 'c52b2ce3-7f95-469c-96b0-479524fb7a1a',
    curatedGenres: ['Action', 'Adventure', 'Horror', 'School Life', 'Supernatural'],
  },
  {
    targetTitle: 'SPY x FAMILY',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: '6b958848-c885-4735-9201-12ee77abcb3c',
    isRecommended: true,
    // Official VIZ Media genres: Action-Adventure, Comedy, Family, Mystery, School Life
    curatedGenres: ['Action', 'Adventure', 'Comedy', 'Family', 'Mystery', 'School Life'],
    officialOverrides: {
      title: 'SPY x FAMILY',
      alternativeTitle: 'Spy × Family · スパイファミリー',
      author: 'Tatsuya Endo',
      artist: 'Tatsuya Endo',
      coverUrl: 'https://dw9to29mmj727.cloudfront.net/products/1974715469.jpg',
      coverSourceUrl: 'https://www.viz.com/manga-books/manga/spy-x-family-volume-1/product/6302',
      officialUrl: 'https://www.viz.com/spy-x-family',
      attribution:
        'Metadata & cover resmi Volume 1 oleh VIZ Media (https://www.viz.com/spy-x-family, ISBN 9781974715466). Referensi chapter via MangaDex API. Hak cipta karya milik Tatsuya Endo / SHUEISHA.',
      coverAttribution:
        'Cover resmi SPY x FAMILY Vol. 1 — VIZ Media (ISBN 9781974715466). © Tatsuya Endo / SHUEISHA.',
    },
  },
  {
    targetTitle: 'Blue Lock',
    expectedType: 'Manga',
    expectedLang: 'ja',
    mangadexId: '4141c5dc-c525-4df5-afd7-cc7d192a832f',
    curatedGenres: ['Drama', 'Psychological', 'Sports', 'Thriller'],
  },

  // B. MANHWA — KOREA (6)
  {
    targetTitle: 'Solo Leveling',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: '32d76d19-8a05-4db0-9fc2-e0b0648fe9d0',
    isRecommended: true,
    curatedGenres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Supernatural'],
  },
  {
    targetTitle: 'Omniscient Reader',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: '9a414441-bbad-43f1-a3a7-dc262ca790a3',
    isRecommended: true,
    curatedGenres: ['Action', 'Adventure', 'Fantasy', 'Reincarnation', 'Supernatural'],
  },
  {
    targetTitle: 'Tower of God',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: 'c0ee660b-f9f2-45c3-8068-5123ff53f84a',
    curatedGenres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Mystery', 'Psychological'],
  },
  {
    targetTitle: 'The Greatest Estate Developer',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: 'd7f56ace-cd30-48b9-8b64-afeca0077fca',
    curatedGenres: ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Isekai', 'Reincarnation'],
  },
  {
    targetTitle: 'Eleceed',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: '7e544761-7d3d-4fce-8137-719814d7d138',
    curatedGenres: ['Action', 'Adventure', 'Comedy', 'Martial Arts', 'Supernatural'],
  },
  {
    targetTitle: 'Lookism',
    expectedType: 'Manhwa',
    expectedLang: 'ko',
    mangadexId: '596191eb-69ee-4401-983e-cc07e277fa17',
    curatedGenres: ['Action', 'Comedy', 'Drama', 'Martial Arts', 'School Life', 'Supernatural'],
  },

  // C. MANHUA — CHINA (6)
  {
    targetTitle: 'Tales of Demons and Gods',
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: '812f9696-048f-496d-9ed4-84c99345d1fb',
    curatedGenres: ['Action', 'Adventure', 'Martial Arts', 'Romance'],
  },
  {
    targetTitle: 'Martial Peak',
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: 'b1461071-bfbb-43e7-a5b6-a7ba5904649f',
    curatedGenres: ['Action', 'Adventure', 'Fantasy', 'Martial Arts', 'Supernatural'],
  },
  {
    targetTitle: "Heaven Official's Blessing",
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: '322f11ba-7a9d-4a57-83f5-924b8f6319d6',
    curatedGenres: ['Action', 'Drama', 'Historical', 'Mystery', 'Romance', 'Supernatural'],
  },
  {
    targetTitle: 'Grandmaster of Demonic Cultivation',
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: '6e52262f-bcd5-49c4-b93a-f4652d189844',
    curatedGenres: ['Adventure', 'Fantasy', 'Historical', 'Martial Arts', 'Mystery', 'Supernatural'],
  },
  {
    targetTitle: 'Battle Through the Heavens',
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: 'cee2ab81-2ab5-4c91-8715-92848ef5b2d4',
    curatedGenres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Martial Arts', 'Romance'],
  },
  {
    targetTitle: 'Soul Land',
    expectedType: 'Manhua',
    expectedLang: 'zh',
    mangadexId: '39d875a6-5df3-4323-a2da-3a0b50af429a',
    curatedGenres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Isekai', 'Martial Arts', 'Reincarnation', 'Romance'],
  },
];

export const MANGADEX_ATTRIBUTION =
  'Metadata & cover via MangaDex API (https://mangadex.org). Hak cipta karya sepenuhnya milik penulis, ilustrator, dan penerbit resmi.';

export const SMITHSONIAN_CC0_ATTRIBUTION =
  'Katsushika Hokusai — Smithsonian Libraries & Archives (CC0 1.0 Universal Public Domain Dedication).';

export const SYNCABLE_MANGA_FIELDS = [
  'title',
  'alternativeTitle',
  'synopsis',
  'type',
  'countryOfOrigin',
  'author',
  'artist',
  'status',
  'publicationYear',
  'coverUrl',
  'coverSourceUrl',
  'sourceUrl',
  'officialUrl',
  'attribution',
] as const;

export type SyncableMangaField = (typeof SYNCABLE_MANGA_FIELDS)[number];

export interface MangaDexApiRelationship {
  id: string;
  type: string;
  attributes?: {
    name?: string;
    fileName?: string;
  };
}

export interface MangaDexApiManga {
  id: string;
  attributes: {
    title?: Record<string, string>;
    altTitles?: Array<Record<string, string>>;
    description?: Record<string, string>;
    originalLanguage?: string | null;
    status?: string | null;
    year?: number | null;
    links?: Record<string, string> | null;
    tags?: Array<{
      id: string;
      attributes?: {
        name?: Record<string, string>;
        group?: string;
      };
    }>;
  };
  relationships?: MangaDexApiRelationship[];
}

export interface MangaDexApiChapter {
  id: string;
  attributes: {
    volume?: string | null;
    chapter?: string | null;
    title?: string | null;
    translatedLanguage?: string | null;
    externalUrl?: string | null;
    pages?: number | null;
    publishAt?: string | null;
    readableAt?: string | null;
    createdAt?: string | null;
  };
  relationships?: MangaDexApiRelationship[];
}

export interface NormalizedExternalComic {
  title: string;
  slug: string;
  alternativeTitle: string | null;
  synopsis: string | null;
  type: ComicType;
  countryOfOrigin: string | null;
  author: string | null;
  artist: string | null;
  status: ComicStatus;
  publicationYear: number | null;
  coverUrl: string | null;
  coverSourceUrl: string | null;
  coverAttribution?: string | null;
  sourceProvider: 'mangadex' | 'smithsonian_cc0';
  externalId: string;
  sourceUrl: string;
  officialUrl: string | null;
  attribution: string;
  importStatus: ImportStatus;
  genreNames: string[];
}

export interface NormalizedExternalChapter {
  chapterNumber: number;
  volume: string | null;
  title: string;
  publishedAt: Date;
  sourceProvider: 'mangadex' | 'smithsonian_cc0';
  externalId: string;
  externalUrl: string | null;
  scanlationGroup: string | null;
  readMode: 'reader' | 'external';
  attribution: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidMangaDexId(id: string): boolean {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

export function mapMangaDexLanguageToTypeAndCountry(
  lang: string | null | undefined,
): { type: ComicType; countryOfOrigin: string | null } {
  const normalized = String(lang || '').toLowerCase();
  if (normalized === 'ko') {
    return { type: 'Manhwa', countryOfOrigin: 'South Korea' };
  }
  if (normalized === 'zh' || normalized === 'zh-hk') {
    return { type: 'Manhua', countryOfOrigin: 'China' };
  }
  if (normalized === 'ja') {
    return { type: 'Manga', countryOfOrigin: 'Japan' };
  }
  return { type: 'Manga', countryOfOrigin: null };
}

export function mapMangaDexStatus(status: string | null | undefined): ComicStatus {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'completed') return 'Completed';
  if (normalized === 'hiatus') return 'Hiatus';
  if (normalized === 'cancelled') return 'Cancelled';
  return 'Ongoing';
}

function normalizeTextKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/[×]/g, 'x')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractMangaDexTitles(
  attrs: MangaDexApiManga['attributes'],
  preferredEnglishTitle?: string,
): { title: string; alternativeTitle: string | null } {
  const primaryValues = Object.values(attrs.title ?? {})
    .map((s) => s.trim())
    .filter(Boolean);
  const altEntries = (attrs.altTitles ?? []).flatMap((obj) =>
    Object.entries(obj ?? {}).map(([lang, val]) => ({ lang, val: String(val || '').trim() })),
  );
  const englishAlts = altEntries.filter((e) => e.lang === 'en' && e.val).map((e) => e.val);

  let primaryTitle = attrs.title?.['en']?.trim() || '';

  if (!primaryTitle && preferredEnglishTitle) {
    const targetNorm = normalizeTextKey(preferredEnglishTitle);
    const exactAlt = englishAlts.find((t) => normalizeTextKey(t) === targetNorm);
    const partialAlt = englishAlts.find((t) => normalizeTextKey(t).includes(targetNorm));
    primaryTitle = exactAlt || partialAlt || englishAlts[0] || primaryValues[0] || '';
  }

  if (!primaryTitle) {
    primaryTitle = englishAlts[0] || primaryValues[0] || 'Untitled';
  }

  // Collect verified alternative titles (original language, Romanized, and secondary English)
  const altSet = new Set<string>();
  const primaryKey = normalizeTextKey(primaryTitle);

  for (const val of primaryValues) {
    if (normalizeTextKey(val) !== primaryKey) altSet.add(val);
  }
  for (const preferredLang of ['ja', 'ko', 'zh', 'zh-hk', 'ja-ro', 'ko-ro', 'zh-ro', 'en']) {
    for (const entry of altEntries) {
      if (entry.lang === preferredLang && entry.val && normalizeTextKey(entry.val) !== primaryKey) {
        altSet.add(entry.val);
        if (altSet.size >= 3) break;
      }
    }
    if (altSet.size >= 3) break;
  }

  const altList = Array.from(altSet).slice(0, 3);
  return {
    title: primaryTitle,
    alternativeTitle: altList.length > 0 ? altList.join(' · ') : null,
  };
}

export function cleanMangaDexDescription(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  // Remove markdown link wrappers [label](url) -> label and horizontal rule dividers
  const cleaned = raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function extractMangaDexOfficialUrl(
  links: Record<string, string> | null | undefined,
): string | null {
  if (!links) return null;
  const candidates = [links['engtl'], links['raw']];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && isSafeExternalUrl(candidate.trim())) {
      return candidate.trim();
    }
  }
  return null;
}

export function buildMangaDexCoverUrls(
  mangaId: string,
  coverFileName: string | null | undefined,
): { coverUrl: string; coverSourceUrl: string } | null {
  if (!isValidMangaDexId(mangaId) || !coverFileName || typeof coverFileName !== 'string') {
    return null;
  }
  const safeFile = coverFileName.trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(safeFile)) {
    return null;
  }
  const coverSourceUrl = `https://uploads.mangadex.org/covers/${mangaId}/${safeFile}`;
  const coverUrl = `${coverSourceUrl}.512.jpg`;
  return { coverUrl, coverSourceUrl };
}

export function mapMangaDexPayload(
  payload: MangaDexApiManga,
  preferredEnglishTitle?: string,
): NormalizedExternalComic {
  const attrs = payload.attributes ?? {};
  const rels = payload.relationships ?? [];

  const { title, alternativeTitle } = extractMangaDexTitles(attrs, preferredEnglishTitle);
  const { type, countryOfOrigin } = mapMangaDexLanguageToTypeAndCountry(attrs.originalLanguage);
  const status = mapMangaDexStatus(attrs.status);

  const authors = Array.from(
    new Set(
      rels
        .filter((r) => r.type === 'author')
        .map((r) => r.attributes?.name?.trim())
        .filter((n): n is string => Boolean(n)),
    ),
  );
  const artists = Array.from(
    new Set(
      rels
        .filter((r) => r.type === 'artist')
        .map((r) => r.attributes?.name?.trim())
        .filter((n): n is string => Boolean(n)),
    ),
  );

  const coverRel = rels.find((r) => r.type === 'cover_art');
  const coverInfo = buildMangaDexCoverUrls(payload.id, coverRel?.attributes?.fileName);

  const rawDesc = attrs.description?.['en'] ?? Object.values(attrs.description ?? {})[0] ?? null;
  const synopsis = cleanMangaDexDescription(rawDesc);

  const rawGenreTags = (attrs.tags ?? [])
    .filter((t) => {
      const group = t.attributes?.group;
      const name = t.attributes?.name?.['en']?.trim() ?? '';
      if (!name) return false;
      if (group === 'genre') return true;
      if (group === 'theme') return APPROVED_THEME_SLUGS.has(slugify(name));
      return false;
    })
    .map((t) => t.attributes?.name?.['en']?.trim() ?? '')
    .filter(Boolean);

  const genreNames = normalizeGenreNames(rawGenreTags);

  const publicationYear =
    typeof attrs.year === 'number' && Number.isInteger(attrs.year) && attrs.year >= 1800
      ? attrs.year
      : null;

  const sourceUrl = `https://mangadex.org/title/${payload.id}`;
  const officialUrl = extractMangaDexOfficialUrl(attrs.links);

  const base: NormalizedExternalComic = {
    title,
    slug: slugify(title),
    alternativeTitle,
    synopsis,
    type,
    countryOfOrigin,
    author: authors.length > 0 ? authors.join(', ') : null,
    artist: artists.length > 0 ? artists.join(', ') : null,
    status,
    publicationYear,
    coverUrl: coverInfo?.coverUrl ?? null,
    coverSourceUrl: coverInfo?.coverSourceUrl ?? null,
    coverAttribution: coverInfo ? 'Cover via MangaDex API (https://mangadex.org).' : null,
    sourceProvider: 'mangadex',
    externalId: payload.id,
    sourceUrl,
    officialUrl,
    attribution: MANGADEX_ATTRIBUTION,
    importStatus: coverInfo ? 'APPROVED' : 'NEEDS_REVIEW',
    genreNames,
  };

  return applyCuratedOverrides(base);
}

export function applyCuratedOverrides(
  comic: NormalizedExternalComic,
): NormalizedExternalComic {
  const curated = CURATED_TARGET_CATALOG.find(
    (entry) => entry.mangadexId.toLowerCase() === comic.externalId.toLowerCase(),
  );
  if (!curated) return comic;

  const overrides = curated.officialOverrides;
  const nextTitle = overrides?.title ?? comic.title;
  const nextCoverUrl = overrides?.coverUrl ?? comic.coverUrl;
  const nextCoverSourceUrl = overrides?.coverSourceUrl ?? comic.coverSourceUrl;

  return {
    ...comic,
    title: nextTitle,
    slug: slugify(nextTitle),
    alternativeTitle: overrides?.alternativeTitle ?? comic.alternativeTitle,
    author: overrides?.author ?? comic.author,
    artist: overrides?.artist ?? comic.artist,
    coverUrl: nextCoverUrl,
    coverSourceUrl: nextCoverSourceUrl,
    coverAttribution: overrides?.coverAttribution ?? comic.coverAttribution,
    officialUrl: overrides?.officialUrl ?? comic.officialUrl,
    attribution: overrides?.attribution ?? comic.attribution,
    importStatus: nextCoverUrl ? 'APPROVED' : 'NEEDS_REVIEW',
    genreNames: normalizeGenreNames(curated.curatedGenres),
  };
}

export function normalizeMangaDexFeedChapters(
  feedItems: MangaDexApiChapter[],
  maxChapters = 15,
): NormalizedExternalChapter[] {
  const byNumber = new Map<number, NormalizedExternalChapter>();

  for (const item of feedItems) {
    const attrs = item.attributes ?? {};
    const num = Number.parseFloat(String(attrs.chapter ?? ''));
    if (!Number.isFinite(num) || num < 0) continue;

    const groups = Array.from(
      new Set(
        (item.relationships ?? [])
          .filter((r) => r.type === 'scanlation_group')
          .map((r) => r.attributes?.name?.trim())
          .filter((n): n is string => Boolean(n)),
      ),
    );
    const scanlationGroup = groups.length > 0 ? groups.join(', ') : null;

    const rawExternal = typeof attrs.externalUrl === 'string' ? attrs.externalUrl.trim() : '';
    const hasOfficialExternal = Boolean(rawExternal && isSafeExternalUrl(rawExternal));
    const externalUrl = hasOfficialExternal
      ? rawExternal
      : isValidMangaDexId(item.id)
        ? `https://mangadex.org/chapter/${item.id}`
        : null;

    if (!externalUrl) continue;

    const publishedDate = new Date(attrs.publishAt || attrs.readableAt || attrs.createdAt || Date.now());
    const safePublished = Number.isNaN(publishedDate.getTime()) ? new Date() : publishedDate;

    const rawTitle = typeof attrs.title === 'string' ? attrs.title.trim() : '';
    const title = rawTitle || `Chapter ${num}`;

    const attribution = hasOfficialExternal
      ? `Tautan baca resmi via ${scanlationGroup || 'Penerbit Resmi'} (referensi MangaDex API).`
      : `Referensi chapter via MangaDex${scanlationGroup ? ` · Grup penerjemah: ${scanlationGroup}` : ''}.`;

    const existing = byNumber.get(num);
    // Prefer official external links over general MangaDex chapter links when deduplicating
    if (!existing || (hasOfficialExternal && existing.externalUrl?.includes('mangadex.org'))) {
      byNumber.set(num, {
        chapterNumber: num,
        volume: attrs.volume ? String(attrs.volume).trim() : null,
        title,
        publishedAt: safePublished,
        sourceProvider: 'mangadex',
        externalId: item.id,
        externalUrl,
        scanlationGroup,
        readMode: 'external',
        attribution,
      });
    }
  }

  return Array.from(byNumber.values())
    .sort((a, b) => b.chapterNumber - a.chapterNumber)
    .slice(0, maxChapters);
}

export function parseManualOverrideFields(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function serializeManualOverrideFields(fields: Iterable<string>): string | null {
  const unique = Array.from(new Set(fields)).sort();
  return unique.length > 0 ? JSON.stringify(unique) : null;
}

export function mergeWithManualOverrides<T extends Record<string, unknown>>(
  existing: T,
  incoming: Partial<T>,
  manualOverrideFieldsRaw: string | null | undefined,
): Partial<T> {
  const locked = parseManualOverrideFields(manualOverrideFieldsRaw);
  const patch: Partial<T> = {};

  for (const key of SYNCABLE_MANGA_FIELDS) {
    if (locked.has(key)) continue;
    if (key in incoming) {
      (patch as Record<string, unknown>)[key] = (incoming as Record<string, unknown>)[key];
    }
  }

  return patch;
}

export interface CatalogDryRunSummary {
  totalTargets: number;
  byType: { Manga: number; Manhwa: number; Manhua: number };
  invalidIds: string[];
  duplicateIds: string[];
  duplicateTitles: string[];
  nonCanonicalGenres: string[];
  items: Array<{
    targetTitle: string;
    expectedType: ComicType;
    expectedLang: 'ja' | 'ko' | 'zh';
    mangadexId: string;
    validId: boolean;
    genres: CanonicalGenre[];
    hasOfficialCoverOverride: boolean;
    coverSource: string;
    isFeatured: boolean;
    isRecommended: boolean;
  }>;
}

/**
 * Pure, offline dry-run audit for the 18 curated real comic catalog targets.
 * Guarantees no database writes, no fake chapters/pages, and canonical genres only.
 */
export function buildCatalogDryRunReport(
  targets: readonly CuratedTargetComic[] = CURATED_TARGET_CATALOG,
): CatalogDryRunSummary {
  const byType = { Manga: 0, Manhwa: 0, Manhua: 0 };
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const invalidIds: string[] = [];
  const duplicateIds: string[] = [];
  const duplicateTitles: string[] = [];
  const nonCanonicalGenres: string[] = [];

  const items = targets.map((t) => {
    byType[t.expectedType] += 1;
    const validId = isValidMangaDexId(t.mangadexId);
    if (!validId) invalidIds.push(t.targetTitle);

    const idKey = t.mangadexId.toLowerCase();
    if (seenIds.has(idKey)) duplicateIds.push(t.mangadexId);
    seenIds.add(idKey);

    const titleKey = t.targetTitle.toLowerCase().trim();
    if (seenTitles.has(titleKey)) duplicateTitles.push(t.targetTitle);
    seenTitles.add(titleKey);

    for (const g of t.curatedGenres) {
      if (!(CANONICAL_GENRES as readonly string[]).includes(g)) {
        nonCanonicalGenres.push(`${t.targetTitle}:${g}`);
      }
    }

    const hasOfficialCoverOverride = Boolean(t.officialOverrides?.coverUrl);
    return {
      targetTitle: t.targetTitle,
      expectedType: t.expectedType,
      expectedLang: t.expectedLang,
      mangadexId: t.mangadexId,
      validId,
      genres: [...t.curatedGenres],
      hasOfficialCoverOverride,
      coverSource: hasOfficialCoverOverride
        ? 'official_override'
        : 'mangadex_api_cover_art',
      isFeatured: Boolean(t.isFeatured),
      isRecommended: Boolean(t.isRecommended),
    };
  });

  return {
    totalTargets: targets.length,
    byType,
    invalidIds,
    duplicateIds,
    duplicateTitles,
    nonCanonicalGenres,
    items,
  };
}
