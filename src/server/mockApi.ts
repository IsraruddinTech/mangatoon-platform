import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { INITIAL_GENRES, INITIAL_MANGAS } from '../db/seed.ts';
import { extractRequestToken, passesCsrfCheck } from '../middleware/auth.ts';
import {
  CURATED_TARGET_CATALOG,
  isValidMangaDexId,
  mapMangaDexPayload,
  mergeWithManualOverrides,
  parseManualOverrideFields,
  serializeManualOverrideFields,
  SMITHSONIAN_CC0_ATTRIBUTION,
} from '../utils/catalogMapper.ts';
import {
  assignFeaturedGenreArtwork,
  getEquivalentGenreSlugs,
} from '../utils/genreDiscovery.ts';
import {
  fetchMangaDexById,
  fetchMangaDexFeedChapters,
  fetchMangaDexStats,
  type ImportedComicReportItem,
  searchMangaDex,
} from './catalogImporter.ts';
import {
  SESSION_TTL_SECONDS,
  buildClearSessionCookie,
  buildSessionCookie,
  generateOpaqueToken,
  getAdminSetupToken,
  hashOpaqueToken,
  hashPassword,
  isSmtpConfigured,
  safeEqualStrings,
  verifyPassword,
} from '../utils/crypto.ts';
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
} from '../utils/platform.ts';
import {
  isSafeExternalUrl,
  isSafeImageUrl,
  isValidComicStatus,
  isValidComicType,
  isValidEmail,
  isValidImportStatus,
  slugify,
  validatePassword,
  validateStrictPageReorder,
} from '../utils/validation.ts';

const SMITHSONIAN_IIIF_MANIFEST =
  'https://iiif.archive.org/iiif/denshinkaishuhov14katsa/manifest.json';
const SMITHSONIAN_SOURCE_URL =
  'https://library.si.edu/digital-library/book/denshinkaishuhov14katsa';
const SMITHSONIAN_COVER_URL =
  'https://library.si.edu/sites/default/files/books/covers/denshinkaishuhov14katsa_cover.jpg';

interface MockUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  passwordHash: string | null;
  role: 'USER' | 'ADMIN';
  avatarUrl?: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MockGenre {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockManga {
  id: number;
  title: string;
  slug: string;
  alternativeTitle: string | null;
  synopsis: string | null;
  type: string;
  countryOfOrigin: string | null;
  author: string | null;
  artist: string | null;
  status: string;
  publicationYear: number | null;
  coverUrl: string | null;
  coverSourceUrl: string | null;
  coverAttribution: string | null;
  bannerUrl: string | null;
  rating: number;
  viewsCount: number;
  isFeatured: boolean;
  isRecommended: boolean;
  isDemo: boolean;
  isPublished: boolean;
  sourceProvider: string | null;
  externalId: string | null;
  sourceUrl: string | null;
  officialUrl: string | null;
  attribution: string | null;
  importStatus: string;
  manualOverrideFields: string | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockChapter {
  id: number;
  mangaId: number;
  chapterNumber: number;
  volume: string | null;
  title: string;
  publishedAt: Date;
  viewsCount: number;
  sourceProvider: string | null;
  externalId: string | null;
  externalUrl: string | null;
  scanlationGroup: string | null;
  readMode: string;
  attribution: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockPage {
  id: number;
  chapterId: number;
  pageNumber: number;
  imageUrl: string;
  caption: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockBookmark {
  id: number;
  userId: number;
  mangaId: number;
  createdAt: Date;
}

interface MockActivity {
  id: number;
  actorId: number | null;
  actorName: string;
  action: string;
  entityType: string;
  entityName: string;
  createdAt: Date;
}

interface MockRequest extends Request {
  mockUser?: Omit<MockUser, 'passwordHash' | 'updatedAt'>;
  mockSessionToken?: string;
}

interface MockSession {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  userAgent: string | null;
  revokedAt: Date | null;
}

interface MockPasswordResetToken {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

function toSafeUser(u: MockUser) {
  return {
    id: u.id,
    uid: u.uid,
    name: u.name,
    email: u.email,
    role: u.role,
    avatarUrl: u.avatarUrl ?? null,
    isActive: u.isActive,
    createdAt: u.createdAt,
  };
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader('Set-Cookie', buildSessionCookie(token));
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', buildClearSessionCookie());
}

export function createMockApiRouter(isProd: boolean): Router {
  const router = Router();

  let nextUserId = 1;
  let nextGenreId = 1;
  let nextMangaId = 1;
  let nextChapterId = 1;
  let nextPageId = 1;
  let nextBookmarkId = 1;
  let nextActivityId = 1;
  let nextProgressId = 1;
  let nextHistoryId = 1;
  let nextReviewId = 1;
  let nextNotificationId = 1;
  let nextImportLogId = 1;

  const users: MockUser[] = [];
  const sessions = new Map<string, MockSession>();
  const passwordResetTokens = new Map<string, MockPasswordResetToken>();
  const genres: MockGenre[] = [];
  const mangas: MockManga[] = [];
  const mangaGenreLinks: Array<{ mangaId: number; genreId: number }> = [];
  const chapters: MockChapter[] = [];
  const chapterPages: MockPage[] = [];
  const bookmarks: MockBookmark[] = [];
  const activityLogs: MockActivity[] = [];
  const readingProgressList: Array<{
    id: number;
    userId: number;
    mangaId: number;
    chapterId: number;
    pageNumber: number;
    scrollPercent: number;
    lastReadAt: Date;
  }> = [];
  const readingHistoryList: Array<{
    id: number;
    userId: number;
    mangaId: number;
    chapterId: number;
    pageNumber: number;
    lastReadAt: Date;
  }> = [];
  const userGenrePrefs: Array<{ userId: number; genreId: number }> = [];
  const mangaRatingsList: Array<{ userId: number; mangaId: number; score: number; updatedAt: Date }> = [];
  const mangaReviewsList: Array<{
    id: number;
    userId: number;
    mangaId: number;
    rating: number | null;
    content: string;
    isHidden: boolean;
    moderationNote: string | null;
    likesCount: number;
    createdAt: Date;
    updatedAt: Date;
  }> = [];
  const reviewLikesSet = new Set<string>();
  const notificationsList: Array<{
    id: number;
    userId: number;
    type: 'SYSTEM' | 'CHAPTER_UPDATE' | 'BOOKMARK_UPDATE' | 'REVIEW_MODERATION';
    title: string;
    message: string;
    linkUrl: string | null;
    isRead: boolean;
    createdAt: Date;
  }> = [];
  const importLogsList: Array<{
    id: number;
    actorName: string;
    sourceProvider: string;
    externalId: string | null;
    title: string | null;
    status: string;
    message: string | null;
    createdAt: Date;
  }> = [];

  // Seed legacy demo comics first (never deleted; hidden once real catalog import succeeds)
  const now = new Date();
  const initialGenreBySlug = new Map<string, MockGenre>();

  for (const g of INITIAL_GENRES) {
    const record: MockGenre = {
      id: nextGenreId++,
      name: g.name,
      slug: g.slug,
      description: g.description,
      createdAt: now,
      updatedAt: now,
    };
    genres.push(record);
    initialGenreBySlug.set(record.slug, record);
  }

  for (const m of INITIAL_MANGAS) {
    const manga: MockManga = {
      id: nextMangaId++,
      title: m.title,
      slug: m.slug,
      alternativeTitle: m.alternativeTitle,
      synopsis: m.synopsis,
      type: m.type,
      countryOfOrigin:
        m.type === 'Manhwa' ? 'South Korea' : m.type === 'Manhua' ? 'China' : 'Japan',
      author: m.author,
      artist: m.artist,
      status: m.status,
      publicationYear: null,
      coverUrl: m.coverUrl,
      coverSourceUrl: null,
      coverAttribution: 'Ilustrasi demo orisinal MangaToon.',
      bannerUrl: m.bannerUrl,
      rating: m.rating,
      viewsCount: m.viewsCount,
      isFeatured: m.isFeatured,
      isRecommended: m.isRecommended,
      isDemo: true,
      isPublished: true,
      sourceProvider: 'demo_seed',
      externalId: m.slug,
      sourceUrl: null,
      officialUrl: null,
      attribution: 'Konten demo orisinal MangaToon.',
      importStatus: 'APPROVED',
      manualOverrideFields: null,
      lastSyncedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    mangas.push(manga);

    for (const gSlug of m.genreSlugs) {
      const genre = initialGenreBySlug.get(gSlug);
      if (genre) {
        mangaGenreLinks.push({ mangaId: manga.id, genreId: genre.id });
      }
    }

    for (const ch of m.chapters) {
      const publishedAt = new Date(Date.now() - ch.daysAgo * 24 * 60 * 60 * 1000);
      const chapter: MockChapter = {
        id: nextChapterId++,
        mangaId: manga.id,
        chapterNumber: ch.number,
        volume: null,
        title: ch.title,
        publishedAt,
        viewsCount: Math.floor(m.viewsCount / (m.chapters.length + 1)),
        sourceProvider: 'demo_seed',
        externalId: null,
        externalUrl: null,
        scanlationGroup: null,
        readMode: 'reader',
        attribution: null,
        createdAt: publishedAt,
        updatedAt: publishedAt,
      };
      chapters.push(chapter);

      for (const pageNum of [1, 2, 3, 4]) {
        chapterPages.push({
          id: nextPageId++,
          chapterId: chapter.id,
          pageNumber: pageNum,
          imageUrl: `/api/demo-pages/${m.slug}/${ch.number}/${pageNum}.svg`,
          caption: `${m.title} — Chapter ${ch.number}, Halaman ${pageNum}`,
          createdAt: publishedAt,
          updatedAt: publishedAt,
        });
      }
    }
  }

  activityLogs.push({
    id: nextActivityId++,
    actorId: null,
    actorName: 'System Seed',
    action: 'SEED',
    entityType: 'CATALOG',
    entityName: `${mangas.length} Komik Demo & ${genres.length} Genre Awal (arsip rollback)`,
    createdAt: now,
  });

  function logActivity(
    actor: MockRequest['mockUser'] | { id: number | null; name: string },
    action: string,
    entityType: string,
    entityName: string,
  ) {
    activityLogs.unshift({
      id: nextActivityId++,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? 'Admin',
      action,
      entityType,
      entityName,
      createdAt: new Date(),
    });
    if (activityLogs.length > 150) activityLogs.length = 150;
  }

  function ensureGenresByNames(names: string[]): number[] {
    const ids: number[] = [];
    for (const rawName of names) {
      const name = rawName.trim();
      if (name.length < 2) continue;
      const slug = slugify(name);
      let existing = genres.find((g) => g.slug === slug);
      if (!existing) {
        const ts = new Date();
        existing = {
          id: nextGenreId++,
          name,
          slug,
          description: `Koleksi komik dengan kategori ${name}.`,
          createdAt: ts,
          updatedAt: ts,
        };
        genres.push(existing);
      }
      ids.push(existing.id);
    }
    return Array.from(new Set(ids));
  }

  async function upsertMangaDexInMemory(params: {
    mangadexId: string;
    preferredEnglishTitle?: string;
    isFeatured?: boolean;
    isRecommended?: boolean;
    publishImmediately?: boolean;
    statsMap?: Map<string, { rating: number; follows: number }>;
    actor?: { id: number | null; name: string };
  }): Promise<ImportedComicReportItem> {
    const targetLabel = params.preferredEnglishTitle || params.mangadexId;
    try {
      const raw = await fetchMangaDexById(params.mangadexId);
      if (!raw) {
        return {
          targetTitle: targetLabel,
          status: 'NOT_FOUND',
          sourceProvider: 'mangadex',
          hasCover: false,
          chaptersImported: 0,
          readMode: 'none',
          message: 'Judul tidak ditemukan di MangaDex API.',
        };
      }

      const mapped = mapMangaDexPayload(raw, params.preferredEnglishTitle);
      const stat = params.statsMap?.get(mapped.externalId);
      const feedChapters = await fetchMangaDexFeedChapters(mapped.externalId);

      const publishFlag =
        params.publishImmediately !== undefined
          ? params.publishImmediately && mapped.importStatus === 'APPROVED'
          : mapped.importStatus === 'APPROVED';

      let record = mangas.find(
        (m) => m.sourceProvider === 'mangadex' && m.externalId === mapped.externalId,
      );
      let action: 'IMPORTED' | 'UPDATED' = 'IMPORTED';

      if (record) {
        action = 'UPDATED';
        const safePatch = mergeWithManualOverrides(
          record as unknown as Record<string, unknown>,
          {
            title: mapped.title,
            alternativeTitle: mapped.alternativeTitle,
            synopsis: mapped.synopsis,
            type: mapped.type,
            countryOfOrigin: mapped.countryOfOrigin,
            author: mapped.author,
            artist: mapped.artist,
            status: mapped.status,
            publicationYear: mapped.publicationYear,
            coverUrl: mapped.coverUrl,
            coverSourceUrl: mapped.coverSourceUrl,
            sourceUrl: mapped.sourceUrl,
            officialUrl: mapped.officialUrl,
            attribution: mapped.attribution,
          },
          record.manualOverrideFields,
        );
        Object.assign(record, safePatch);
        if (mapped.coverAttribution && !parseManualOverrideFields(record.manualOverrideFields).has('coverUrl')) {
          record.coverAttribution = mapped.coverAttribution;
        }
        record.rating = stat?.rating ?? record.rating;
        record.viewsCount = Math.max(record.viewsCount, stat?.follows ?? 0);
        record.lastSyncedAt = new Date();
        record.updatedAt = new Date();
      } else {
        let slug = mapped.slug;
        if (mangas.some((m) => m.slug === slug)) {
          slug = `${slug}-${mapped.externalId.slice(0, 6)}`;
        }
        const ts = new Date();
        record = {
          id: nextMangaId++,
          title: mapped.title,
          slug,
          alternativeTitle: mapped.alternativeTitle,
          synopsis: mapped.synopsis,
          type: mapped.type,
          countryOfOrigin: mapped.countryOfOrigin,
          author: mapped.author,
          artist: mapped.artist,
          status: mapped.status,
          publicationYear: mapped.publicationYear,
          coverUrl: mapped.coverUrl,
          coverSourceUrl: mapped.coverSourceUrl,
          coverAttribution: mapped.coverAttribution ?? null,
          bannerUrl: null,
          rating: stat?.rating ?? 4.5,
          viewsCount: stat?.follows ?? 0,
          isFeatured: Boolean(params.isFeatured),
          isRecommended: Boolean(params.isRecommended),
          isDemo: false,
          isPublished: publishFlag,
          sourceProvider: 'mangadex',
          externalId: mapped.externalId,
          sourceUrl: mapped.sourceUrl,
          officialUrl: mapped.officialUrl,
          attribution: mapped.attribution,
          importStatus: mapped.importStatus,
          manualOverrideFields: null,
          lastSyncedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        };
        mangas.push(record);
      }

      const genreIds = ensureGenresByNames(mapped.genreNames);
      if (genreIds.length > 0) {
        for (let i = mangaGenreLinks.length - 1; i >= 0; i -= 1) {
          if (mangaGenreLinks[i].mangaId === record.id) {
            mangaGenreLinks.splice(i, 1);
          }
        }
        for (const genreId of genreIds) {
          mangaGenreLinks.push({ mangaId: record.id, genreId });
        }
      }

      let upsertedChapters = 0;
      for (const ch of feedChapters) {
        const existingCh = chapters.find(
          (c) => c.mangaId === record!.id && c.chapterNumber === ch.chapterNumber,
        );
        if (existingCh) {
          if (existingCh.readMode === 'external') {
            existingCh.volume = ch.volume;
            existingCh.title = ch.title;
            existingCh.publishedAt = ch.publishedAt;
            existingCh.externalId = ch.externalId;
            existingCh.externalUrl = ch.externalUrl;
            existingCh.scanlationGroup = ch.scanlationGroup;
            existingCh.attribution = ch.attribution;
            existingCh.updatedAt = new Date();
            upsertedChapters += 1;
          }
        } else {
          chapters.push({
            id: nextChapterId++,
            mangaId: record.id,
            chapterNumber: ch.chapterNumber,
            volume: ch.volume,
            title: ch.title,
            publishedAt: ch.publishedAt,
            viewsCount: 0,
            sourceProvider: 'mangadex',
            externalId: ch.externalId,
            externalUrl: ch.externalUrl,
            scanlationGroup: ch.scanlationGroup,
            readMode: 'external',
            attribution: ch.attribution,
            createdAt: ch.publishedAt,
            updatedAt: new Date(),
          });
          upsertedChapters += 1;
        }
      }

      if (params.actor) {
        logActivity(
          params.actor,
          action === 'IMPORTED' ? 'IMPORT' : 'SYNC',
          'MANGA',
          `${record.title} (mangadex:${mapped.externalId.slice(0, 8)})`,
        );
      }

      return {
        targetTitle: record.title,
        status: mapped.importStatus === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : action,
        mangaId: record.id,
        externalId: mapped.externalId,
        sourceProvider: 'mangadex',
        type: mapped.type,
        hasCover: Boolean(mapped.coverUrl),
        chaptersImported: upsertedChapters,
        readMode: upsertedChapters > 0 ? 'external' : 'none',
      };
    } catch (error) {
      return {
        targetTitle: targetLabel,
        status: 'ERROR',
        sourceProvider: 'mangadex',
        externalId: params.mangadexId,
        hasCover: false,
        chaptersImported: 0,
        readMode: 'none',
        message: error instanceof Error ? error.message : 'Gagal mengimpor dari MangaDex.',
      };
    }
  }

  async function upsertSmithsonianInMemory(actor?: {
    id: number | null;
    name: string;
  }): Promise<ImportedComicReportItem> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(SMITHSONIAN_IIIF_MANIFEST, {
        headers: { 'User-Agent': 'MangaToonCatalog/1.0 (+https://mangatoon.local)', Accept: 'application/json' },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new Error(`HTTP ${res.status} dari iiif.archive.org`);
      const manifest = (await res.json()) as {
        items?: Array<{
          items?: Array<{
            items?: Array<{
              body?: { id?: string; service?: Array<{ id?: string }> };
            }>;
          }>;
        }>;
      };

      const canvases = (manifest.items ?? []).slice(4, 16);
      const pageUrls: string[] = [];
      for (const canvas of canvases) {
        const body = canvas.items?.[0]?.items?.[0]?.body;
        const serviceId = body?.service?.[0]?.id;
        const url = serviceId ? `${serviceId}/full/1000,/0/default.jpg` : body?.id || '';
        if (url && isSafeExternalUrl(url)) pageUrls.push(url);
      }

      const externalId = 'denshinkaishuhov14katsa';
      const title = 'Hokusai Manga (Vol. 14 — CC0 Public Domain)';
      let record = mangas.find(
        (m) => m.sourceProvider === 'smithsonian_cc0' && m.externalId === externalId,
      );
      let action: 'IMPORTED' | 'UPDATED' = 'IMPORTED';
      const payload = {
        title,
        alternativeTitle: 'Denshin Kaishu Hokusai Manga · 伝神開手北斎漫画',
        synopsis:
          'Koleksi sketsa klasik Jepang karya maestro ukiyo-e Katsushika Hokusai (Volume 14), didigitalisasi oleh Smithsonian Libraries & Archives di bawah lisensi CC0 1.0 Public Domain sehingga seluruh halaman dapat dibaca penuh secara legal melalui Comic Reader vertikal.',
        type: 'Manga',
        countryOfOrigin: 'Japan',
        author: 'Katsushika Hokusai',
        artist: 'Katsushika Hokusai',
        status: 'Completed',
        publicationYear: 1875,
        coverUrl: SMITHSONIAN_COVER_URL,
        coverSourceUrl: SMITHSONIAN_COVER_URL,
        sourceUrl: SMITHSONIAN_SOURCE_URL,
        officialUrl: SMITHSONIAN_SOURCE_URL,
        attribution: SMITHSONIAN_CC0_ATTRIBUTION,
      };

      if (record) {
        action = 'UPDATED';
        const safePatch = mergeWithManualOverrides(
          record as unknown as Record<string, unknown>,
          payload,
          record.manualOverrideFields,
        );
        Object.assign(record, safePatch);
        record.lastSyncedAt = new Date();
        record.updatedAt = new Date();
      } else {
        const ts = new Date();
        record = {
          id: nextMangaId++,
          ...payload,
          slug: 'hokusai-manga-vol-14-cc0',
          coverAttribution: SMITHSONIAN_CC0_ATTRIBUTION,
          bannerUrl: null,
          rating: 4.8,
          viewsCount: 18500,
          isFeatured: false,
          isRecommended: true,
          isDemo: false,
          isPublished: true,
          sourceProvider: 'smithsonian_cc0',
          externalId,
          importStatus: 'APPROVED',
          manualOverrideFields: null,
          lastSyncedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        };
        mangas.push(record);
      }

      const genreIds = ensureGenresByNames(['Historical', 'Slice of Life', 'Adventure']);
      for (const gid of genreIds) {
        if (!mangaGenreLinks.some((l) => l.mangaId === record!.id && l.genreId === gid)) {
          mangaGenreLinks.push({ mangaId: record.id, genreId: gid });
        }
      }

      let ch = chapters.find((c) => c.mangaId === record!.id && c.chapterNumber === 1);
      if (!ch) {
        ch = {
          id: nextChapterId++,
          mangaId: record.id,
          chapterNumber: 1,
          volume: '14',
          title: 'Volume 14 — Sketsa Klasik (Domain Publik CC0)',
          publishedAt: new Date('1875-01-01T00:00:00Z'),
          viewsCount: 0,
          sourceProvider: 'smithsonian_cc0',
          externalId: `${externalId}-ch1`,
          externalUrl: SMITHSONIAN_SOURCE_URL,
          scanlationGroup: 'Smithsonian Libraries & Archives (CC0)',
          readMode: 'reader',
          attribution: SMITHSONIAN_CC0_ATTRIBUTION,
          createdAt: new Date('1875-01-01T00:00:00Z'),
          updatedAt: new Date(),
        };
        chapters.push(ch);
      }

      if (pageUrls.length > 0 && !chapterPages.some((p) => p.chapterId === ch!.id)) {
        pageUrls.forEach((imageUrl, idx) => {
          chapterPages.push({
            id: nextPageId++,
            chapterId: ch!.id,
            pageNumber: idx + 1,
            imageUrl,
            caption: `Hokusai Manga Vol. 14 — Lembar ${idx + 1} (Smithsonian Libraries CC0)`,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        });
      }

      if (actor) {
        logActivity(
          actor,
          action === 'IMPORTED' ? 'IMPORT' : 'SYNC',
          'MANGA',
          `${record.title} (smithsonian_cc0)`,
        );
      }

      return {
        targetTitle: record.title,
        status: action,
        mangaId: record.id,
        externalId,
        sourceProvider: 'smithsonian_cc0',
        type: 'Manga',
        hasCover: true,
        chaptersImported: pageUrls.length > 0 ? 1 : 0,
        readMode: 'reader',
      };
    } catch (error) {
      return {
        targetTitle: 'Hokusai Manga (Vol. 14 — CC0 Public Domain)',
        status: 'ERROR',
        sourceProvider: 'smithsonian_cc0',
        hasCover: false,
        chaptersImported: 0,
        readMode: 'none',
        message: error instanceof Error ? error.message : 'Gagal mengimpor koleksi Smithsonian CC0.',
      };
    }
  }

  async function runBatchCatalogImport(options?: {
    includePublicDomainShowcase?: boolean;
    hideDemoAfterSuccess?: boolean;
    actor?: { id: number | null; name: string };
  }) {
    const statsMap = await fetchMangaDexStats(CURATED_TARGET_CATALOG.map((t) => t.mangadexId));
    const results: ImportedComicReportItem[] = [];

    // Fetch in small batches of 4 to stay polite with MangaDex API rate limits
    for (let i = 0; i < CURATED_TARGET_CATALOG.length; i += 4) {
      const batch = CURATED_TARGET_CATALOG.slice(i, i + 4);
      const batchResults = await Promise.all(
        batch.map((target) =>
          upsertMangaDexInMemory({
            mangadexId: target.mangadexId,
            preferredEnglishTitle: target.targetTitle,
            isFeatured: target.isFeatured,
            isRecommended: target.isRecommended,
            publishImmediately: true,
            statsMap,
            actor: options?.actor,
          }),
        ),
      );
      results.push(...batchResults);
    }

    let publicDomainItem: ImportedComicReportItem | null = null;
    if (options?.includePublicDomainShowcase !== false) {
      publicDomainItem = await upsertSmithsonianInMemory(options?.actor);
    }

    const succeededCount = results.filter(
      (r) => r.status === 'IMPORTED' || r.status === 'UPDATED',
    ).length;

    let hiddenDemoCount = 0;
    if (options?.hideDemoAfterSuccess !== false && succeededCount >= 12) {
      for (const m of mangas) {
        if (m.isDemo && (m.isPublished || m.isFeatured)) {
          m.isPublished = false;
          m.isFeatured = false;
          m.attribution = 'Konten demo orisinal MangaToon (disembunyikan, rollback tersedia).';
          m.updatedAt = new Date();
          hiddenDemoCount += 1;
        }
      }
    }

    if (options?.actor) {
      logActivity(
        options.actor,
        'IMPORT_BATCH',
        'CATALOG',
        `${succeededCount}/${CURATED_TARGET_CATALOG.length} judul MangaDex terverifikasi${
          hiddenDemoCount > 0 ? `, ${hiddenDemoCount} demo disembunyikan` : ''
        }`,
      );
    }

    return { results, publicDomainItem, succeededCount, hiddenDemoCount };
  }

  let catalogImportDone = false;
  let catalogImportPromise: Promise<void> | null = null;

  async function ensureRealCatalogLoaded(): Promise<void> {
    if (catalogImportDone) return;
    if (!catalogImportPromise) {
      catalogImportPromise = runBatchCatalogImport({
        includePublicDomainShowcase: true,
        hideDemoAfterSuccess: true,
        actor: { id: null, name: 'Catalog Importer (Auto)' },
      })
        .then((summary) => {
          if (summary.succeededCount > 0) {
            catalogImportDone = true;
          }
          console.log(
            `[MangaToon] Verified real catalog loaded: ${summary.succeededCount}/18 MangaDex + ${
              summary.publicDomainItem?.status ?? 'SKIPPED'
            } Smithsonian CC0 (hidden ${summary.hiddenDemoCount} demo comics).`,
          );
        })
        .catch((err) => {
          console.warn('[MangaToon] Auto real catalog import failed; keeping demo archive visible:', err);
        })
        .finally(() => {
          catalogImportPromise = null;
        });
    }
    await catalogImportPromise;
  }

  // Trigger background warm-up on server startup so first user request is instant
  void ensureRealCatalogLoaded();

  function isPublicManga(m: MockManga): boolean {
    return m.isPublished && m.importStatus === 'APPROVED';
  }

  function hydrateManga(m: MockManga) {
    const genreIds = mangaGenreLinks
      .filter((l) => l.mangaId === m.id)
      .map((l) => l.genreId);
    const mangaGenres = genres
      .filter((g) => genreIds.includes(g.id))
      .map((g) => ({ id: g.id, name: g.name, slug: g.slug }));
    const mangaChapters = chapters
      .filter((c) => c.mangaId === m.id)
      .sort((a, b) => b.chapterNumber - a.chapterNumber);
    const latest = mangaChapters[0] ?? null;

    return {
      ...m,
      genres: mangaGenres,
      latestChapter: latest
        ? {
            id: latest.id,
            chapterNumber: latest.chapterNumber,
            volume: latest.volume,
            title: latest.title,
            publishedAt: latest.publishedAt,
            externalUrl: latest.externalUrl,
            scanlationGroup: latest.scanlationGroup,
            readMode: latest.readMode,
          }
        : null,
      chapterCount: mangaChapters.length,
    };
  }

  function createMockSession(userId: number, req: Request): string {
    const token = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(token);
    const now = new Date();
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 250) : null;
    sessions.set(tokenHash, {
      userId,
      tokenHash,
      expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
      createdAt: now,
      lastUsedAt: now,
      userAgent: ua,
      revokedAt: null,
    });
    return token;
  }

  function revokeUserSessions(userId: number): void {
    const now = new Date();
    for (const s of sessions.values()) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = now;
      }
    }
  }

  function resolveUserFromToken(token: string): MockRequest['mockUser'] | null {
    if (!token || token.length < 16 || token.length > 512) return null;
    const tokenHash = hashOpaqueToken(token);
    const session = sessions.get(tokenHash);
    if (!session || session.revokedAt) return null;
    const now = new Date();
    if (session.expiresAt.getTime() <= now.getTime()) return null;

    const found = users.find((u) => u.id === session.userId);
    if (!found || !found.isActive) return null;
    session.lastUsedAt = now;
    return toSafeUser(found);
  }

  function optionalAuth(req: MockRequest, _res: Response, next: NextFunction) {
    const { token } = extractRequestToken(req);
    if (token) {
      const user = resolveUserFromToken(token);
      if (user) {
        req.mockUser = user;
        req.mockSessionToken = token;
      }
    }
    next();
  }

  function requireAuth(req: MockRequest, res: Response, next: NextFunction) {
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      res.status(401).json({ error: 'Silakan login terlebih dahulu untuk mengakses fitur ini.' });
      return;
    }
    if (viaCookie && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Permintaan ditolak oleh validasi keamanan CSRF.' });
      return;
    }
    const user = resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid, kedaluwarsa, atau akun dinonaktifkan.' });
      return;
    }
    req.mockUser = user;
    req.mockSessionToken = token;
    next();
  }

  function requireAdmin(req: MockRequest, res: Response, next: NextFunction) {
    if (!req.mockUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (req.mockUser.role !== 'ADMIN') {
      res.status(403).json({ error: 'Akses ditolak. Hanya administrator yang dapat mengakses halaman ini.' });
      return;
    }
    next();
  }

  // Health check
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      environment: isProd ? 'production' : 'development',
      runtime: 'node-express-mock-dev',
      database: 'in-memory-verified-catalog',
      databaseProvider: 'mock-dev',
      imageMode: 'external-url',
      realCatalogLoaded: catalogImportDone,
      totalMangas: mangas.length,
      publishedRealMangas: mangas.filter((m) => !m.isDemo && isPublicManga(m)).length,
      adminInitialized: users.some((u) => u.role === 'ADMIN'),
      setupTokenConfigured: getAdminSetupToken().length > 0,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // Auth routes
  router.get('/auth/status', (_req, res) => {
    const hasAdmin = users.some((u) => u.role === 'ADMIN');
    const setupToken = getAdminSetupToken();
    res.json({
      hasAdmin,
      bootstrapAvailable: !hasAdmin,
      requiresSetupToken: !hasAdmin && setupToken.length > 0,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  router.post('/auth/register', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined;

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Nama lengkap harus antara 2 hingga 80 karakter.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Format alamat email tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
      return;
    }
    if (users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'Email sudah terdaftar. Silakan gunakan email lain atau login.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const created: MockUser = {
      id: nextUserId++,
      uid: null,
      name,
      email,
      passwordHash,
      role: 'USER',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    users.push(created);

    const token = createMockSession(created.id, req);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toSafeUser(created) });
  });

  router.post('/auth/login', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Masukkan email dan password yang valid.' });
      return;
    }

    const found = users.find((u) => u.email === email);
    if (!found || !found.passwordHash || !(await verifyPassword(password, found.passwordHash))) {
      res.status(401).json({ error: 'Email atau password salah.' });
      return;
    }
    if (!found.isActive) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
      return;
    }

    const token = createMockSession(found.id, req);
    setSessionCookie(res, token);
    res.json({ token, user: toSafeUser(found) });
  });

  router.post('/auth/admin-setup', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined;
    const setupToken =
      typeof req.body?.setupToken === 'string' ? req.body.setupToken.trim() : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Nama administrator harus antara 2 hingga 80 karakter.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Format email administrator tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
      return;
    }

    const envSetupToken = getAdminSetupToken();
    if (envSetupToken.length > 0 && (!setupToken || !safeEqualStrings(setupToken, envSetupToken))) {
      res.status(403).json({ error: 'Token setup administrator tidak valid.' });
      return;
    }

    if (users.some((u) => u.role === 'ADMIN')) {
      res.status(403).json({
        error:
          'Akun administrator sudah aktif. Mekanisme setup awal telah dinonaktifkan secara permanen.',
      });
      return;
    }
    if (users.some((u) => u.email === email)) {
      res.status(409).json({
        error: 'Email sudah terdaftar sebagai akun lain. Gunakan email baru khusus administrator.',
      });
      return;
    }

    const created: MockUser = {
      id: nextUserId++,
      uid: null,
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'ADMIN',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    users.push(created);
    logActivity(toSafeUser(created), 'SETUP', 'ADMIN', `Aktivasi akun administrator (${created.email})`);

    const token = createMockSession(created.id, req);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toSafeUser(created) });
  });

  router.get('/auth/session', optionalAuth, (req: MockRequest, res) => {
    if (!req.mockUser) {
      res.json({ user: null, token: null });
      return;
    }
    res.json({ user: req.mockUser, token: req.mockSessionToken ?? null });
  });

  router.get('/auth/me', requireAuth, (req: MockRequest, res) => {
    res.json({ user: req.mockUser!, token: req.mockSessionToken ?? null });
  });

  router.post('/auth/change-password', requireAuth, async (req: MockRequest, res) => {
    const authUser = req.mockUser!;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!currentPassword) {
      res.status(400).json({ error: 'Password saat ini wajib diisi.' });
      return;
    }
    const pwdCheck = validatePassword(newPassword);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Password baru harus berbeda dari password saat ini.' });
      return;
    }

    const found = users.find((u) => u.id === authUser.id);
    if (!found || !found.passwordHash || !(await verifyPassword(currentPassword, found.passwordHash))) {
      res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    found.passwordHash = await hashPassword(newPassword);
    found.updatedAt = new Date();
    revokeUserSessions(found.id);
    const newToken = createMockSession(found.id, req);
    setSessionCookie(res, newToken);
    res.json({
      message: 'Password berhasil diperbarui. Sesi perangkat lain telah dikeluarkan.',
      token: newToken,
      user: toSafeUser(found),
    });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (!isSmtpConfigured()) {
      res.status(503).json({
        smtpConfigured: false,
        emailSent: false,
        error:
          'Layanan email pemulihan password (SMTP) belum dikonfigurasi pada server. Hubungi administrator untuk membantu reset password akun Anda.',
      });
      return;
    }
    res.status(501).json({
      smtpConfigured: true,
      emailSent: false,
      error:
        'Pengiriman email otomatis SMTP belum diaktifkan pada build ini. Hubungi administrator untuk reset password.',
    });
  });

  router.post('/auth/reset-password', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!token || token.length < 16) {
      res.status(400).json({ error: 'Token reset password tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
      return;
    }

    const tokenHash = hashOpaqueToken(token);
    const entry = passwordResetTokens.get(tokenHash);
    const now = new Date();
    if (!entry || entry.usedAt || entry.expiresAt.getTime() <= now.getTime()) {
      res.status(400).json({ error: 'Token reset password tidak valid atau sudah kedaluwarsa.' });
      return;
    }
    const found = users.find((u) => u.id === entry.userId);
    if (!found) {
      res.status(400).json({ error: 'Token reset password tidak valid atau sudah kedaluwarsa.' });
      return;
    }
    entry.usedAt = now;
    found.passwordHash = await hashPassword(password);
    found.updatedAt = now;
    revokeUserSessions(found.id);
    clearSessionCookie(res);
    res.json({ message: 'Password berhasil diatur ulang. Silakan login dengan password baru Anda.' });
  });

  router.post('/auth/logout', (req, res) => {
    const { token, viaCookie } = extractRequestToken(req);
    if (viaCookie && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Permintaan logout ditolak oleh validasi keamanan CSRF.' });
      return;
    }
    if (token) {
      const entry = sessions.get(hashOpaqueToken(token));
      if (entry && !entry.revokedAt) {
        entry.revokedAt = new Date();
      }
    }
    clearSessionCookie(res);
    res.json({ message: 'Logout berhasil.' });
  });

  // Public comic routes
  router.get('/home', optionalAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const publicMangas = mangas
      .filter(isPublicManga)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const hydrated = publicMangas.map(hydrateManga);
    const featured = hydrated.find((m) => m.isFeatured) ?? hydrated[0] ?? null;
    const trending = [...hydrated]
      .sort((a, b) => b.rating * 10000 + b.viewsCount - (a.rating * 10000 + a.viewsCount))
      .slice(0, 6);
    const popular = [...hydrated].sort((a, b) => b.viewsCount - a.viewsCount).slice(0, 6);
    const latestUpdates = [...hydrated]
      .sort((a, b) => {
        const aTime = a.latestChapter
          ? new Date(a.latestChapter.publishedAt).getTime()
          : new Date(a.updatedAt).getTime();
        const bTime = b.latestChapter
          ? new Date(b.latestChapter.publishedAt).getTime()
          : new Date(b.updatedAt).getTime();
        return bTime - aTime;
      })
      .slice(0, 6);
    const recentlyAdded = [...hydrated]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6);
    const recommended = hydrated.filter((m) => m.isRecommended).slice(0, 6);

    const publicMangaMap = new Map(publicMangas.map((m) => [m.id, m]));
    const genreCountsMap = new Map<number, Set<number>>();
    const artworkCandidates: Array<{
      genreId: number;
      mangaId: number;
      title: string;
      coverUrl: string | null;
      viewsCount: number;
      rating: number;
    }> = [];
    for (const link of mangaGenreLinks) {
      const m = publicMangaMap.get(link.mangaId);
      if (!m) continue;
      let set = genreCountsMap.get(link.genreId);
      if (!set) {
        set = new Set<number>();
        genreCountsMap.set(link.genreId, set);
      }
      set.add(link.mangaId);
      artworkCandidates.push({
        genreId: link.genreId,
        mangaId: m.id,
        title: m.title,
        coverUrl: m.coverUrl,
        viewsCount: m.viewsCount,
        rating: m.rating,
      });
    }
    const genresWithCount = assignFeaturedGenreArtwork(
      [...genres]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => ({
          ...g,
          mangaCount: genreCountsMap.get(g.id)?.size ?? 0,
        })),
      artworkCandidates,
    );

    let continueReading: unknown[] = [];
    let recentlyRead: unknown[] = [];
    let personalized: unknown[] = [];
    if (req.mockUser) {
      const uid = req.mockUser.id;
      const mangaMap = new Map(hydrated.map((m) => [m.id, m]));
      const chMap = new Map(chapters.map((c) => [c.id, c]));
      continueReading = readingProgressList
        .filter((p) => p.userId === uid && mangaMap.has(p.mangaId) && chMap.has(p.chapterId))
        .sort((a, b) => b.lastReadAt.getTime() - a.lastReadAt.getTime())
        .slice(0, 6)
        .map((p) => {
          const ch = chMap.get(p.chapterId)!;
          return {
            ...p,
            manga: mangaMap.get(p.mangaId),
            chapter: { id: ch.id, chapterNumber: ch.chapterNumber, title: ch.title, publishedAt: ch.publishedAt, readMode: ch.readMode },
          };
        });
      recentlyRead = readingHistoryList
        .filter((h) => h.userId === uid && mangaMap.has(h.mangaId) && chMap.has(h.chapterId))
        .sort((a, b) => b.lastReadAt.getTime() - a.lastReadAt.getTime())
        .slice(0, 6)
        .map((h) => {
          const ch = chMap.get(h.chapterId)!;
          return {
            ...h,
            manga: mangaMap.get(h.mangaId),
            chapter: { id: ch.id, chapterNumber: ch.chapterNumber, title: ch.title, publishedAt: ch.publishedAt, readMode: ch.readMode },
          };
        });
      const interactedIds = Array.from(
        new Set([
          ...bookmarks.filter((b) => b.userId === uid).map((b) => b.mangaId),
          ...readingHistoryList.filter((h) => h.userId === uid).map((h) => h.mangaId),
        ]),
      );
      const interactedSet = new Set(interactedIds);
      const weights = new Map<number, number>();
      const authors = new Set<string>();
      for (const c of hydrated) {
        if (interactedSet.has(c.id)) {
          if (c.author) authors.add(c.author.trim().toLowerCase());
          for (const g of c.genres) weights.set(g.id, (weights.get(g.id) ?? 0) + 1);
        }
      }
      personalized = rankPersonalizedComics({
        catalog: hydrated,
        preferredGenreIds: userGenrePrefs.filter((p) => p.userId === uid).map((p) => p.genreId),
        interactedMangaIds: interactedIds,
        interactedGenreWeights: weights,
        interactedAuthors: authors,
        limit: 6,
      });
    }

    res.json({
      featured,
      trending,
      popular,
      latestUpdates,
      recentlyAdded,
      recommended: recommended.length > 0 ? recommended : hydrated.slice(0, 6),
      continueReading,
      recentlyRead,
      personalized,
      totalComics: publicMangas.length,
      genres: genresWithCount,
    });
  });

  router.get('/genres', async (_req, res) => {
    await ensureRealCatalogLoaded();
    const publicMangas = mangas.filter(isPublicManga);
    const publicMangaMap = new Map(publicMangas.map((m) => [m.id, m]));
    const genreCountsMap = new Map<number, Set<number>>();
    const artworkCandidates: Array<{
      genreId: number;
      mangaId: number;
      title: string;
      coverUrl: string | null;
      viewsCount: number;
      rating: number;
    }> = [];
    for (const link of mangaGenreLinks) {
      const m = publicMangaMap.get(link.mangaId);
      if (!m) continue;
      let set = genreCountsMap.get(link.genreId);
      if (!set) {
        set = new Set<number>();
        genreCountsMap.set(link.genreId, set);
      }
      set.add(link.mangaId);
      artworkCandidates.push({
        genreId: link.genreId,
        mangaId: m.id,
        title: m.title,
        coverUrl: m.coverUrl,
        viewsCount: m.viewsCount,
        rating: m.rating,
      });
    }
    const all = assignFeaturedGenreArtwork(
      [...genres]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => ({
          ...g,
          mangaCount: genreCountsMap.get(g.id)?.size ?? 0,
        })),
      artworkCandidates,
    );
    res.json({
      genres: all,
      totalGenres: all.length,
      totalComics: publicMangas.length,
    });
  });

  router.get('/mangas', async (req, res) => {
    await ensureRealCatalogLoaded();
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const type = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';
    const genreSlug = typeof req.query['genre'] === 'string' ? req.query['genre'].trim() : '';
    const status = typeof req.query['status'] === 'string' ? req.query['status'].trim() : '';
    const country = typeof req.query['country'] === 'string' ? req.query['country'].trim() : '';
    const yearRaw = typeof req.query['year'] === 'string' ? req.query['year'].trim() : '';
    const year = yearRaw ? Number.parseInt(yearRaw, 10) : null;
    const sort = typeof req.query['sort'] === 'string' ? req.query['sort'].trim() : 'popular';
    const page = Math.max(1, Number.parseInt(String(req.query['page'] ?? '1'), 10) || 1);
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query['limit'] ?? '12'), 10) || 12));

    const allPublic = mangas.filter(isPublicManga);
    let filtered = [...allPublic];

    if (q) {
      filtered = filtered.filter((m) =>
        [m.title, m.alternativeTitle, m.author, m.artist]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(q)),
      );
    }
    if (type && isValidComicType(type)) {
      filtered = filtered.filter((m) => m.type === type);
    }
    if (status && isValidComicStatus(status)) {
      filtered = filtered.filter((m) => m.status === status);
    }
    if (country) {
      filtered = filtered.filter((m) => m.countryOfOrigin === country);
    }
    if (year !== null && Number.isInteger(year) && year >= 1800 && year <= 2100) {
      filtered = filtered.filter((m) => m.publicationYear === year);
    }
    if (genreSlug) {
      const equivalentSlugs = new Set(getEquivalentGenreSlugs(genreSlug));
      const targetGenreIds = new Set(
        genres.filter((g) => equivalentSlugs.has(g.slug.toLowerCase())).map((g) => g.id),
      );
      if (targetGenreIds.size === 0) {
        res.json({ items: [], facets: { countries: [], years: [] }, pagination: { page, limit, total: 0, totalPages: 0 } });
        return;
      }
      const matchingIds = new Set(
        mangaGenreLinks.filter((l) => targetGenreIds.has(l.genreId)).map((l) => l.mangaId),
      );
      filtered = filtered.filter((m) => matchingIds.has(m.id));
    }

    filtered.sort((a, b) => {
      if (sort === 'latest') return b.updatedAt.getTime() - a.updatedAt.getTime();
      if (sort === 'rating') return b.rating - a.rating;
      if (sort === 'title') return a.title.localeCompare(b.title);
      return b.viewsCount - a.viewsCount;
    });

    const countries = Array.from(
      new Set(allPublic.map((m) => m.countryOfOrigin).filter((c): c is string => Boolean(c))),
    ).sort();
    const years = Array.from(
      new Set(allPublic.map((m) => m.publicationYear).filter((y): y is number => typeof y === 'number')),
    ).sort((a, b) => b - a);

    const total = filtered.length;
    const paged = filtered.slice((page - 1) * limit, page * limit).map(hydrateManga);
    res.json({
      items: paged,
      facets: { countries, years },
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  });

  router.get('/mangas/:slug', optionalAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const slug = String(req.params['slug'] ?? '').trim();
    const manga = mangas.find((m) => m.slug === slug);
    const isAdmin = req.mockUser?.role === 'ADMIN';
    if (!manga || (!isAdmin && !isPublicManga(manga))) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    manga.viewsCount += 1;
    const genreIds = mangaGenreLinks
      .filter((l) => l.mangaId === manga.id)
      .map((l) => l.genreId);
    const mangaGenres = genres
      .filter((g) => genreIds.includes(g.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((g) => ({ id: g.id, name: g.name, slug: g.slug }));
    const mangaChapters = chapters
      .filter((c) => c.mangaId === manga.id)
      .sort((a, b) => b.chapterNumber - a.chapterNumber)
      .map((ch) => ({
        ...ch,
        pageCount: chapterPages.filter((p) => p.chapterId === ch.id).length,
      }));
    const isBookmarked = req.mockUser
      ? bookmarks.some((b) => b.userId === req.mockUser!.id && b.mangaId === manga.id)
      : false;

    const allHydrated = mangas.filter(isPublicManga).map(hydrateManga);
    const genreSet = new Set(genreIds);
    const relatedComics = allHydrated
      .filter((m) => m.id !== manga.id)
      .map((m) => ({ manga: m, overlap: m.genres.filter((g) => genreSet.has(g.id)).length }))
      .filter((x) => x.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap || b.manga.viewsCount - a.manga.viewsCount)
      .slice(0, 6)
      .map((x) => x.manga);

    const authorKey = (manga.author ?? '').trim().toLowerCase();
    const sameAuthorComics = authorKey
      ? allHydrated
          .filter((m) => m.id !== manga.id && (m.author ?? '').trim().toLowerCase() === authorKey)
          .slice(0, 6)
      : [];

    res.json({
      manga: { ...manga, genres: mangaGenres },
      chapters: mangaChapters,
      isBookmarked,
      relatedComics,
      sameAuthorComics,
    });
  });

  router.get('/mangas/:slug/chapters/:chapterId', optionalAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const slug = String(req.params['slug'] ?? '').trim();
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    if (!slug || !Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'Parameter chapter tidak valid.' });
      return;
    }

    const manga = mangas.find((m) => m.slug === slug);
    const isAdmin = req.mockUser?.role === 'ADMIN';
    if (!manga || (!isAdmin && !isPublicManga(manga))) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const allChapters = chapters
      .filter((c) => c.mangaId === manga.id)
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
    const currentIndex = allChapters.findIndex((c) => c.id === chapterId);
    if (currentIndex === -1) {
      res.status(404).json({ error: 'Chapter tidak ditemukan untuk komik ini.' });
      return;
    }

    const currentChapter = allChapters[currentIndex];
    currentChapter.viewsCount += 1;
    const pages = chapterPages
      .filter((p) => p.chapterId === chapterId)
      .sort((a, b) => a.pageNumber - b.pageNumber);

    res.json({
      manga: {
        id: manga.id,
        title: manga.title,
        slug: manga.slug,
        type: manga.type,
        coverUrl: manga.coverUrl,
        sourceProvider: manga.sourceProvider,
        sourceUrl: manga.sourceUrl,
        officialUrl: manga.officialUrl,
        attribution: manga.attribution,
        isPublished: manga.isPublished,
        importStatus: manga.importStatus,
      },
      chapter: currentChapter,
      pages,
      prevChapter: currentIndex > 0 ? allChapters[currentIndex - 1] : null,
      nextChapter: currentIndex < allChapters.length - 1 ? allChapters[currentIndex + 1] : null,
      allChapters,
    });
  });

  // Bookmarks routes
  router.get('/bookmarks', requireAuth, (req: MockRequest, res) => {
    const userBookmarks = bookmarks
      .filter((b) => b.userId === req.mockUser!.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = userBookmarks
      .map((b) => {
        const manga = mangas.find((m) => m.id === b.mangaId);
        if (!manga) return null;
        return {
          bookmarkId: b.id,
          bookmarkedAt: b.createdAt,
          manga: hydrateManga(manga),
        };
      })
      .filter(Boolean);
    res.json({ items });
  });

  router.post('/bookmarks/:mangaId', requireAuth, (req: MockRequest, res) => {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    if (!Number.isInteger(mangaId) || mangaId <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }
    if (!mangas.some((m) => m.id === mangaId)) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    if (!bookmarks.some((b) => b.userId === req.mockUser!.id && b.mangaId === mangaId)) {
      bookmarks.push({
        id: nextBookmarkId++,
        userId: req.mockUser!.id,
        mangaId,
        createdAt: new Date(),
      });
    }
    res.status(201).json({ bookmarked: true, mangaId });
  });

  router.delete('/bookmarks/:mangaId', requireAuth, (req: MockRequest, res) => {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    const idx = bookmarks.findIndex((b) => b.userId === req.mockUser!.id && b.mangaId === mangaId);
    if (idx !== -1) bookmarks.splice(idx, 1);
    res.json({ bookmarked: false, mangaId });
  });

  // User profile, favorite genres, reading progress/history, recommendations, ratings/reviews, notifications
  router.get('/profile', requireAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const uid = req.mockUser!.id;
    const bmCount = bookmarks.filter((b) => b.userId === uid).length;
    const histRows = readingHistoryList.filter((h) => h.userId === uid);
    const readMangaIds = Array.from(new Set(histRows.map((h) => h.mangaId)));
    const topGenresMap = new Map<number, { id: number; name: string; slug: string; count: number }>();
    for (const mId of readMangaIds) {
      for (const link of mangaGenreLinks.filter((l) => l.mangaId === mId)) {
        const g = genres.find((x) => x.id === link.genreId);
        if (!g) continue;
        const cur = topGenresMap.get(g.id) ?? { id: g.id, name: g.name, slug: g.slug, count: 0 };
        cur.count += 1;
        topGenresMap.set(g.id, cur);
      }
    }
    const favoriteGenres = userGenrePrefs
      .filter((p) => p.userId === uid)
      .map((p) => genres.find((g) => g.id === p.genreId))
      .filter((g): g is MockGenre => Boolean(g))
      .map((g) => ({ id: g.id, name: g.name, slug: g.slug }));
    const fullUser = users.find((u) => u.id === uid);
    res.json({
      user: fullUser ? toSafeUser(fullUser) : req.mockUser!,
      favoriteGenres,
      stats: {
        totalBookmarks: bmCount,
        totalChaptersRead: histRows.length,
        totalComicsRead: readMangaIds.length,
        topGenres: Array.from(topGenresMap.values()).sort((a, b) => b.count - a.count).slice(0, 5),
        recentActivityCount: histRows.length,
      },
    });
  });

  router.patch('/profile', requireAuth, (req: MockRequest, res) => {
    const name = typeof req.body?.name === 'string' ? sanitizePlainText(req.body.name, 80) : '';
    const avatarRaw =
      req.body?.avatarUrl !== undefined ? String(req.body.avatarUrl ?? '').trim() : undefined;
    if (name.length < 2) {
      res.status(400).json({ error: 'Nama tampilan minimal 2 karakter.' });
      return;
    }
    if (avatarRaw && !isSafeImageUrl(avatarRaw)) {
      res.status(400).json({ error: 'URL foto profil tidak valid.' });
      return;
    }
    const target = users.find((u) => u.id === req.mockUser!.id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    target.name = name;
    if (avatarRaw !== undefined) target.avatarUrl = avatarRaw || null;
    target.updatedAt = new Date();
    res.json({ user: toSafeUser(target) });
  });

  router.get('/profile/genres', requireAuth, (req: MockRequest, res) => {
    const uid = req.mockUser!.id;
    const saved = userGenrePrefs
      .filter((p) => p.userId === uid)
      .map((p) => genres.find((g) => g.id === p.genreId))
      .filter((g): g is MockGenre => Boolean(g))
      .map((g) => ({ id: g.id, name: g.name, slug: g.slug }));
    res.json({ genres: saved });
  });

  router.put('/profile/genres', requireAuth, (req: MockRequest, res) => {
    const uid = req.mockUser!.id;
    const rawIds: unknown[] = Array.isArray(req.body?.genreIds) ? req.body.genreIds : [];
    const ids = Array.from(
      new Set(rawIds.map((id) => Number.parseInt(String(id), 10)).filter((n) => Number.isInteger(n) && n > 0)),
    ).slice(0, 20);
    const validIds = ids.filter((id) => genres.some((g) => g.id === id));
    if (validIds.length !== ids.length) {
      res.status(400).json({ error: 'Terdapat ID genre yang tidak valid.' });
      return;
    }
    for (let i = userGenrePrefs.length - 1; i >= 0; i--) {
      if (userGenrePrefs[i].userId === uid) userGenrePrefs.splice(i, 1);
    }
    for (const gid of validIds) userGenrePrefs.push({ userId: uid, genreId: gid });
    const saved = validIds
      .map((id) => genres.find((g) => g.id === id)!)
      .map((g) => ({ id: g.id, name: g.name, slug: g.slug }));
    res.json({ genres: saved });
  });

  router.get('/reading-progress', requireAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const uid = req.mockUser!.id;
    const items = readingProgressList
      .filter((p) => p.userId === uid)
      .sort((a, b) => b.lastReadAt.getTime() - a.lastReadAt.getTime())
      .map((p) => {
        const m = mangas.find((x) => x.id === p.mangaId && isPublicManga(x));
        const ch = chapters.find((x) => x.id === p.chapterId);
        if (!m || !ch) return null;
        return {
          ...p,
          manga: hydrateManga(m),
          chapter: { id: ch.id, chapterNumber: ch.chapterNumber, title: ch.title, publishedAt: ch.publishedAt, readMode: ch.readMode },
        };
      })
      .filter(Boolean);
    res.json({ items });
  });

  router.put('/reading-progress', requireAuth, (req: MockRequest, res) => {
    const uid = req.mockUser!.id;
    const mangaId = Number.parseInt(String(req.body?.mangaId ?? ''), 10);
    const chapterId = Number.parseInt(String(req.body?.chapterId ?? ''), 10);
    const pageNumber = normalizePageNumber(req.body?.pageNumber);
    const scrollPercent = normalizeScrollPercent(req.body?.scrollPercent);
    const ch = chapters.find((c) => c.id === chapterId && c.mangaId === mangaId);
    if (!ch) {
      res.status(404).json({ error: 'Chapter tidak ditemukan untuk komik ini.' });
      return;
    }
    const ts = new Date();
    let prog = readingProgressList.find((p) => p.userId === uid && p.mangaId === mangaId);
    if (prog) {
      prog.chapterId = chapterId;
      prog.pageNumber = pageNumber;
      prog.scrollPercent = scrollPercent;
      prog.lastReadAt = ts;
    } else {
      prog = { id: nextProgressId++, userId: uid, mangaId, chapterId, pageNumber, scrollPercent, lastReadAt: ts };
      readingProgressList.push(prog);
    }
    let hist = readingHistoryList.find((h) => h.userId === uid && h.chapterId === chapterId);
    if (hist) {
      hist.pageNumber = pageNumber;
      hist.lastReadAt = ts;
    } else {
      hist = { id: nextHistoryId++, userId: uid, mangaId, chapterId, pageNumber, lastReadAt: ts };
      readingHistoryList.push(hist);
    }
    res.json({ progress: prog });
  });

  router.get('/reading-history', requireAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const uid = req.mockUser!.id;
    const items = readingHistoryList
      .filter((h) => h.userId === uid)
      .sort((a, b) => b.lastReadAt.getTime() - a.lastReadAt.getTime())
      .map((h) => {
        const m = mangas.find((x) => x.id === h.mangaId && isPublicManga(x));
        const ch = chapters.find((x) => x.id === h.chapterId);
        if (!m || !ch) return null;
        return {
          ...h,
          manga: hydrateManga(m),
          chapter: { id: ch.id, chapterNumber: ch.chapterNumber, title: ch.title, publishedAt: ch.publishedAt, readMode: ch.readMode },
        };
      })
      .filter(Boolean);
    res.json({ items });
  });

  router.delete('/reading-history/:id', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = readingHistoryList.findIndex((h) => h.id === id && h.userId === req.mockUser!.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Riwayat bacaan tidak ditemukan.' });
      return;
    }
    readingHistoryList.splice(idx, 1);
    res.json({ deletedId: id });
  });

  router.delete('/reading-history', requireAuth, (req: MockRequest, res) => {
    const uid = req.mockUser!.id;
    for (let i = readingHistoryList.length - 1; i >= 0; i--) {
      if (readingHistoryList[i].userId === uid) readingHistoryList.splice(i, 1);
    }
    for (let i = readingProgressList.length - 1; i >= 0; i--) {
      if (readingProgressList[i].userId === uid) readingProgressList.splice(i, 1);
    }
    res.json({ cleared: true });
  });

  router.get('/recommendations', requireAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const uid = req.mockUser!.id;
    const hydrated = mangas.filter(isPublicManga).map(hydrateManga);
    const interactedIds = Array.from(
      new Set([
        ...bookmarks.filter((b) => b.userId === uid).map((b) => b.mangaId),
        ...readingHistoryList.filter((h) => h.userId === uid).map((h) => h.mangaId),
      ]),
    );
    const interactedSet = new Set(interactedIds);
    const weights = new Map<number, number>();
    const authors = new Set<string>();
    for (const c of hydrated) {
      if (interactedSet.has(c.id)) {
        if (c.author) authors.add(c.author.trim().toLowerCase());
        for (const g of c.genres) weights.set(g.id, (weights.get(g.id) ?? 0) + 1);
      }
    }
    res.json({
      items: rankPersonalizedComics({
        catalog: hydrated,
        preferredGenreIds: userGenrePrefs.filter((p) => p.userId === uid).map((p) => p.genreId),
        interactedMangaIds: interactedIds,
        interactedGenreWeights: weights,
        interactedAuthors: authors,
        limit: 6,
      }),
    });
  });

  router.get('/mangas/:slug/reviews', optionalAuth, async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const slug = String(req.params['slug'] ?? '').trim();
    const manga = mangas.find((m) => m.slug === slug);
    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const ratingsForManga = mangaRatingsList.filter((r) => r.mangaId === manga.id);
    const summary = computeRatingSummary(ratingsForManga.map((r) => r.score));
    const userScore = req.mockUser
      ? (ratingsForManga.find((r) => r.userId === req.mockUser!.id)?.score ?? null)
      : null;
    const reviews = mangaReviewsList
      .filter((r) => r.mangaId === manga.id && !r.isHidden)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => {
        const u = users.find((x) => x.id === r.userId);
        return {
          ...r,
          userName: u?.name ?? 'Pembaca',
          userAvatarUrl: u?.avatarUrl ?? null,
          likedByMe: req.mockUser ? reviewLikesSet.has(`${r.id}:${req.mockUser.id}`) : false,
        };
      });
    res.json({ ratingSummary: { ...summary, userScore }, reviews });
  });

  router.post('/mangas/:slug/rating', requireAuth, (req: MockRequest, res) => {
    const slug = String(req.params['slug'] ?? '').trim();
    const score = clampRatingScore(req.body?.score);
    if (score === null) {
      res.status(400).json({ error: 'Rating harus berupa angka bulat antara 1 hingga 5.' });
      return;
    }
    const manga = mangas.find((m) => m.slug === slug && isPublicManga(m));
    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const uid = req.mockUser!.id;
    const existing = mangaRatingsList.find((r) => r.userId === uid && r.mangaId === manga.id);
    if (existing) {
      existing.score = score;
      existing.updatedAt = new Date();
    } else {
      mangaRatingsList.push({ userId: uid, mangaId: manga.id, score, updatedAt: new Date() });
    }
    const rev = mangaReviewsList.find((r) => r.userId === uid && r.mangaId === manga.id);
    if (rev) rev.rating = score;
    const summary = computeRatingSummary(mangaRatingsList.filter((r) => r.mangaId === manga.id).map((r) => r.score));
    res.json({ ratingSummary: { ...summary, userScore: score } });
  });

  router.post('/mangas/:slug/reviews', requireAuth, (req: MockRequest, res) => {
    const slug = String(req.params['slug'] ?? '').trim();
    const contentCheck = validateReviewContent(req.body?.content);
    if (!contentCheck.valid) {
      res.status(400).json({ error: contentCheck.error });
      return;
    }
    const rawRating = req.body?.rating !== undefined && req.body?.rating !== null ? clampRatingScore(req.body.rating) : null;
    const manga = mangas.find((m) => m.slug === slug && isPublicManga(m));
    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const uid = req.mockUser!.id;
    const ts = new Date();
    if (rawRating !== null) {
      const existingR = mangaRatingsList.find((r) => r.userId === uid && r.mangaId === manga.id);
      if (existingR) { existingR.score = rawRating; existingR.updatedAt = ts; }
      else mangaRatingsList.push({ userId: uid, mangaId: manga.id, score: rawRating, updatedAt: ts });
    }
    let rev = mangaReviewsList.find((r) => r.userId === uid && r.mangaId === manga.id);
    if (rev) {
      rev.content = contentCheck.value;
      if (rawRating !== null) rev.rating = rawRating;
      rev.isHidden = false;
      rev.updatedAt = ts;
    } else {
      rev = {
        id: nextReviewId++,
        userId: uid,
        mangaId: manga.id,
        rating: rawRating,
        content: contentCheck.value,
        isHidden: false,
        moderationNote: null,
        likesCount: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      mangaReviewsList.push(rev);
    }
    res.status(201).json({ review: { ...rev, userName: req.mockUser!.name, likedByMe: false } });
  });

  router.put('/reviews/:id', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const contentCheck = validateReviewContent(req.body?.content);
    if (!contentCheck.valid) {
      res.status(400).json({ error: contentCheck.error });
      return;
    }
    const rev = mangaReviewsList.find((r) => r.id === id && r.userId === req.mockUser!.id);
    if (!rev) {
      res.status(404).json({ error: 'Review tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    rev.content = contentCheck.value;
    rev.updatedAt = new Date();
    res.json({ review: { ...rev, userName: req.mockUser!.name } });
  });

  router.delete('/reviews/:id', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = mangaReviewsList.findIndex((r) => r.id === id && r.userId === req.mockUser!.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Review tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    mangaReviewsList.splice(idx, 1);
    res.json({ deletedId: id });
  });

  router.post('/reviews/:id/like', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const rev = mangaReviewsList.find((r) => r.id === id && !r.isHidden);
    if (!rev) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }
    const key = `${id}:${req.mockUser!.id}`;
    if (reviewLikesSet.has(key)) {
      reviewLikesSet.delete(key);
      rev.likesCount = Math.max(0, rev.likesCount - 1);
      res.json({ likedByMe: false, likesCount: rev.likesCount });
    } else {
      reviewLikesSet.add(key);
      rev.likesCount += 1;
      res.json({ likedByMe: true, likesCount: rev.likesCount });
    }
  });

  router.get('/notifications', requireAuth, (req: MockRequest, res) => {
    const items = notificationsList
      .filter((n) => n.userId === req.mockUser!.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 30);
    res.json({ items, unreadCount: items.filter((n) => !n.isRead).length });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const n = notificationsList.find((x) => x.id === id && x.userId === req.mockUser!.id);
    if (!n) {
      res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      return;
    }
    n.isRead = true;
    res.json({ notification: n });
  });

  router.post('/notifications/read-all', requireAuth, (req: MockRequest, res) => {
    for (const n of notificationsList) {
      if (n.userId === req.mockUser!.id) n.isRead = true;
    }
    res.json({ success: true });
  });

  router.delete('/notifications/:id', requireAuth, (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = notificationsList.findIndex((x) => x.id === id && x.userId === req.mockUser!.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      return;
    }
    notificationsList.splice(idx, 1);
    res.json({ deletedId: id });
  });

  // Admin routes (all protected by requireAuth + requireAdmin)
  const adminRouter = Router();
  adminRouter.use(requireAuth, requireAdmin);

  adminRouter.get('/overview', async (_req, res) => {
    await ensureRealCatalogLoaded();
    const recentMangas = [...mangas]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 6)
      .map(hydrateManga);
    res.json({
      stats: {
        totalMangas: mangas.length,
        totalManga: mangas.filter((m) => m.type === 'Manga').length,
        totalManhwa: mangas.filter((m) => m.type === 'Manhwa').length,
        totalManhua: mangas.filter((m) => m.type === 'Manhua').length,
        totalUsers: users.length,
        totalGenres: genres.length,
        totalChapters: chapters.length,
        totalPages: chapterPages.length,
        totalBookmarks: bookmarks.length,
        totalReviews: mangaReviewsList.length,
      },
      recentMangas,
      recentActivities: activityLogs.slice(0, 12),
    });
  });

  adminRouter.get('/quality', async (_req, res) => {
    await ensureRealCatalogLoaded();
    const items = [...mangas]
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((m) => {
        const issues: string[] = [];
        if (!m.coverUrl) issues.push('Tidak memiliki cover');
        if (!mangaGenreLinks.some((l) => l.mangaId === m.id)) issues.push('Genre belum terhubung');
        if (!m.synopsis || m.synopsis.trim().length < 20) issues.push('Sinopsis belum lengkap');
        if (!m.author) issues.push('Author belum tersedia');
        if (!m.sourceUrl && m.sourceProvider !== 'demo_seed') issues.push('Source URL belum tersedia');
        const chapterCount = chapters.filter((c) => c.mangaId === m.id).length;
        if (chapterCount === 0) issues.push('Belum ada chapter terdaftar');
        if (m.importStatus !== 'APPROVED') issues.push(`Status impor: ${m.importStatus}`);
        return {
          id: m.id,
          title: m.title,
          slug: m.slug,
          type: m.type,
          isPublished: m.isPublished,
          importStatus: m.importStatus,
          sourceProvider: m.sourceProvider,
          issues,
          coverUrl: m.coverUrl,
          chapterCount,
        };
      });
    res.json({
      items,
      summary: {
        totalComics: items.length,
        withIssues: items.filter((i) => i.issues.length > 0).length,
        cleanCount: items.filter((i) => i.issues.length === 0).length,
      },
    });
  });

  adminRouter.get('/reviews', (_req, res) => {
    const items = [...mangaReviewsList]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => ({
        ...r,
        userName: users.find((u) => u.id === r.userId)?.name ?? 'Pengguna',
        mangaTitle: mangas.find((m) => m.id === r.mangaId)?.title ?? '-',
        mangaSlug: mangas.find((m) => m.id === r.mangaId)?.slug ?? '',
      }));
    res.json({ items });
  });

  adminRouter.patch('/reviews/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const rev = mangaReviewsList.find((r) => r.id === id);
    if (!rev) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }
    rev.isHidden = Boolean(req.body?.isHidden);
    rev.moderationNote =
      typeof req.body?.moderationNote === 'string'
        ? sanitizePlainText(req.body.moderationNote, 300) || null
        : null;
    rev.updatedAt = new Date();
    notificationsList.push({
      id: nextNotificationId++,
      userId: rev.userId,
      type: 'REVIEW_MODERATION',
      title: rev.isHidden ? 'Review Anda disembunyikan' : 'Review Anda dipulihkan',
      message: rev.moderationNote || (rev.isHidden ? 'Review disembunyikan oleh moderator.' : 'Review Anda kembali tampil.'),
      linkUrl: null,
      isRead: false,
      createdAt: new Date(),
    });
    logActivity(req.mockUser, rev.isHidden ? 'HIDE_REVIEW' : 'RESTORE_REVIEW', 'REVIEW', `Review #${id}`);
    res.json({ review: rev });
  });

  adminRouter.delete('/reviews/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = mangaReviewsList.findIndex((r) => r.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }
    mangaReviewsList.splice(idx, 1);
    logActivity(req.mockUser, 'DELETE', 'REVIEW', `Review #${id}`);
    res.json({ deletedId: id });
  });

  adminRouter.post('/notifications', (req: MockRequest, res) => {
    const title = sanitizePlainText(req.body?.title, 120);
    const message = sanitizePlainText(req.body?.message, 500);
    const linkUrl = isSafeInternalPath(req.body?.linkUrl);
    const type = isValidNotificationType(req.body?.type) ? req.body.type : 'SYSTEM';
    const targetUserId =
      req.body?.userId !== undefined && req.body?.userId !== null && req.body?.userId !== ''
        ? Number.parseInt(String(req.body.userId), 10)
        : null;
    if (title.length < 3 || message.length < 5) {
      res.status(400).json({ error: 'Judul minimal 3 karakter dan pesan minimal 5 karakter.' });
      return;
    }
    const recipients = targetUserId
      ? users.filter((u) => u.id === targetUserId)
      : users.filter((u) => u.isActive);
    if (recipients.length === 0) {
      res.status(404).json({ error: 'Tidak ada penerima yang cocok.' });
      return;
    }
    const ts = new Date();
    for (const u of recipients) {
      notificationsList.push({ id: nextNotificationId++, userId: u.id, type, title, message, linkUrl, isRead: false, createdAt: ts });
    }
    logActivity(req.mockUser, 'NOTIFY', 'NOTIFICATION', `${title} (${recipients.length} pengguna)`);
    res.status(201).json({ sentCount: recipients.length });
  });

  adminRouter.post('/genres/merge', (req: MockRequest, res) => {
    const sourceId = Number.parseInt(String(req.body?.sourceGenreId ?? ''), 10);
    const targetId = Number.parseInt(String(req.body?.targetGenreId ?? ''), 10);
    const srcIdx = genres.findIndex((g) => g.id === sourceId);
    const tgt = genres.find((g) => g.id === targetId);
    if (srcIdx === -1 || !tgt || sourceId === targetId) {
      res.status(400).json({ error: 'Pilih dua genre berbeda yang valid.' });
      return;
    }
    const sourceName = genres[srcIdx].name;
    let moved = 0;
    for (let i = mangaGenreLinks.length - 1; i >= 0; i--) {
      const link = mangaGenreLinks[i];
      if (link.genreId === sourceId) {
        if (!mangaGenreLinks.some((x) => x.mangaId === link.mangaId && x.genreId === targetId)) {
          mangaGenreLinks.push({ mangaId: link.mangaId, genreId: targetId });
          moved += 1;
        }
        mangaGenreLinks.splice(i, 1);
      }
    }
    genres.splice(srcIdx, 1);
    logActivity(req.mockUser, 'MERGE', 'GENRE', `${sourceName} → ${tgt.name} (${moved} komik)`);
    res.json({ sourceName, targetName: tgt.name, movedCount: moved });
  });

  adminRouter.get('/import/logs', (_req, res) => {
    if (importLogsList.length === 0 && activityLogs.length > 0) {
      const derived = activityLogs
        .filter((a) => a.action.includes('IMPORT') || a.action.includes('SYNC'))
        .map((a) => ({
          id: nextImportLogId++,
          actorName: a.actorName,
          sourceProvider: 'mangadex',
          externalId: null,
          title: a.entityName,
          status: 'SUCCESS',
          message: a.action,
          createdAt: a.createdAt,
        }));
      res.json({ items: derived });
      return;
    }
    res.json({ items: importLogsList });
  });

  adminRouter.post('/upload', (_req, res) => {
    res.status(400).json({
      error:
        'Upload file binary dinonaktifkan pada deployment serverless. Masukkan URL gambar eksternal (HTTPS) yang valid dan diizinkan.',
    });
  });

  adminRouter.get('/mangas', async (_req, res) => {
    await ensureRealCatalogLoaded();
    const items = [...mangas]
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .map(hydrateManga);
    res.json({ items });
  });

  adminRouter.post('/mangas', (req: MockRequest, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const synopsis = typeof req.body?.synopsis === 'string' ? req.body.synopsis.trim() : '';
    const type = req.body?.type;
    const status = req.body?.status ?? 'Ongoing';
    const author = typeof req.body?.author === 'string' ? req.body.author.trim() : '';
    const coverUrl = typeof req.body?.coverUrl === 'string' ? req.body.coverUrl.trim() : '';
    const bannerUrl =
      typeof req.body?.bannerUrl === 'string' && req.body.bannerUrl.trim()
        ? req.body.bannerUrl.trim()
        : null;

    if (
      title.length < 2 ||
      synopsis.length < 10 ||
      !isValidComicType(type) ||
      !isValidComicStatus(status) ||
      author.length < 2
    ) {
      res.status(400).json({ error: 'Data komik belum lengkap atau tidak valid.' });
      return;
    }
    if (!isSafeImageUrl(coverUrl) || (bannerUrl && !isSafeImageUrl(bannerUrl))) {
      res.status(400).json({ error: 'URL gambar cover atau banner tidak valid.' });
      return;
    }

    let slug = slugify(title);
    if (mangas.some((m) => m.slug === slug)) slug = `${slug}-${Date.now().toString(36)}`;
    const ts = new Date();
    const created: MockManga = {
      id: nextMangaId++,
      title,
      slug,
      alternativeTitle:
        typeof req.body?.alternativeTitle === 'string' ? req.body.alternativeTitle.trim() || null : null,
      synopsis,
      type,
      countryOfOrigin:
        typeof req.body?.countryOfOrigin === 'string' && req.body.countryOfOrigin.trim()
          ? req.body.countryOfOrigin.trim()
          : type === 'Manhwa'
            ? 'South Korea'
            : type === 'Manhua'
              ? 'China'
              : 'Japan',
      author,
      artist: typeof req.body?.artist === 'string' ? req.body.artist.trim() || null : null,
      status,
      publicationYear:
        req.body?.publicationYear !== undefined && req.body?.publicationYear !== null && req.body?.publicationYear !== ''
          ? Number.parseInt(String(req.body.publicationYear), 10)
          : null,
      coverUrl,
      coverSourceUrl:
        typeof req.body?.coverSourceUrl === 'string' ? req.body.coverSourceUrl.trim() || null : null,
      coverAttribution:
        typeof req.body?.coverAttribution === 'string'
          ? req.body.coverAttribution.trim() || null
          : null,
      bannerUrl,
      rating: Math.min(5, Math.max(0, Number(req.body?.rating ?? 4.5) || 4.5)),
      viewsCount: 0,
      isFeatured: Boolean(req.body?.isFeatured),
      isRecommended: Boolean(req.body?.isRecommended),
      isDemo: false,
      isPublished: true,
      sourceProvider: 'manual',
      externalId: null,
      sourceUrl:
        typeof req.body?.sourceUrl === 'string' && isSafeExternalUrl(req.body.sourceUrl)
          ? req.body.sourceUrl.trim()
          : null,
      officialUrl:
        typeof req.body?.officialUrl === 'string' && isSafeExternalUrl(req.body.officialUrl)
          ? req.body.officialUrl.trim()
          : null,
      attribution:
        typeof req.body?.attribution === 'string' ? req.body.attribution.trim() || null : null,
      importStatus: 'APPROVED',
      manualOverrideFields: null,
      lastSyncedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    mangas.push(created);

    if (Array.isArray(req.body?.genreIds)) {
      for (const rawGid of req.body.genreIds) {
        const gid = Number.parseInt(String(rawGid), 10);
        if (genres.some((g) => g.id === gid) && !mangaGenreLinks.some((l) => l.mangaId === created.id && l.genreId === gid)) {
          mangaGenreLinks.push({ mangaId: created.id, genreId: gid });
        }
      }
    }

    logActivity(req.mockUser, 'CREATE', 'MANGA', created.title);
    res.status(201).json({ manga: hydrateManga(created) });
  });

  adminRouter.put('/mangas/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = mangas.find((m) => m.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const overrides = parseManualOverrideFields(existing.manualOverrideFields);
    const track = (field: string, prevVal: unknown, nextVal: unknown) => {
      if (prevVal !== nextVal) overrides.add(field);
    };

    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 2) {
      track('title', existing.title, req.body.title.trim());
      existing.title = req.body.title.trim();
    }
    if (typeof req.body?.alternativeTitle === 'string') {
      const next = req.body.alternativeTitle.trim() || null;
      track('alternativeTitle', existing.alternativeTitle, next);
      existing.alternativeTitle = next;
    }
    if (req.body?.synopsis !== undefined) {
      const next = typeof req.body.synopsis === 'string' ? req.body.synopsis.trim() || null : null;
      track('synopsis', existing.synopsis, next);
      existing.synopsis = next;
    }
    if (isValidComicType(req.body?.type)) {
      track('type', existing.type, req.body.type);
      existing.type = req.body.type;
    }
    if (req.body?.countryOfOrigin !== undefined) {
      const next = typeof req.body.countryOfOrigin === 'string' ? req.body.countryOfOrigin.trim() || null : null;
      track('countryOfOrigin', existing.countryOfOrigin, next);
      existing.countryOfOrigin = next;
    }
    if (isValidComicStatus(req.body?.status)) {
      track('status', existing.status, req.body.status);
      existing.status = req.body.status;
    }
    if (req.body?.publicationYear !== undefined) {
      const next =
        req.body.publicationYear === null || req.body.publicationYear === ''
          ? null
          : Number.parseInt(String(req.body.publicationYear), 10);
      track('publicationYear', existing.publicationYear, next);
      existing.publicationYear = next;
    }
    if (isValidImportStatus(req.body?.importStatus)) existing.importStatus = req.body.importStatus;
    if (typeof req.body?.author === 'string') {
      const next = req.body.author.trim() || null;
      track('author', existing.author, next);
      existing.author = next;
    }
    if (typeof req.body?.artist === 'string') {
      const next = req.body.artist.trim() || null;
      track('artist', existing.artist, next);
      existing.artist = next;
    }
    if (typeof req.body?.coverUrl === 'string' && (!req.body.coverUrl.trim() || isSafeImageUrl(req.body.coverUrl))) {
      const next = req.body.coverUrl.trim() || null;
      track('coverUrl', existing.coverUrl, next);
      existing.coverUrl = next;
    }
    if (typeof req.body?.coverSourceUrl === 'string' && (!req.body.coverSourceUrl.trim() || isSafeExternalUrl(req.body.coverSourceUrl))) {
      const next = req.body.coverSourceUrl.trim() || null;
      track('coverSourceUrl', existing.coverSourceUrl, next);
      existing.coverSourceUrl = next;
    }
    if (typeof req.body?.bannerUrl === 'string' && (!req.body.bannerUrl.trim() || isSafeImageUrl(req.body.bannerUrl))) {
      existing.bannerUrl = req.body.bannerUrl.trim() || null;
    }
    if (req.body?.sourceUrl !== undefined) {
      const next = typeof req.body.sourceUrl === 'string' && isSafeExternalUrl(req.body.sourceUrl) ? req.body.sourceUrl.trim() : null;
      track('sourceUrl', existing.sourceUrl, next);
      existing.sourceUrl = next;
    }
    if (req.body?.officialUrl !== undefined) {
      const next = typeof req.body.officialUrl === 'string' && isSafeExternalUrl(req.body.officialUrl) ? req.body.officialUrl.trim() : null;
      track('officialUrl', existing.officialUrl, next);
      existing.officialUrl = next;
    }
    if (req.body?.attribution !== undefined) {
      const next = typeof req.body.attribution === 'string' ? req.body.attribution.trim() || null : null;
      track('attribution', existing.attribution, next);
      existing.attribution = next;
    }
    if (req.body?.rating !== undefined) {
      existing.rating = Math.min(5, Math.max(0, Number(req.body.rating) || 0));
    }
    if (req.body?.isFeatured !== undefined) existing.isFeatured = Boolean(req.body.isFeatured);
    if (req.body?.isRecommended !== undefined) existing.isRecommended = Boolean(req.body.isRecommended);
    if (req.body?.isPublished !== undefined) existing.isPublished = Boolean(req.body.isPublished);
    existing.manualOverrideFields = serializeManualOverrideFields(overrides);
    existing.updatedAt = new Date();

    if (Array.isArray(req.body?.genreIds)) {
      for (let i = mangaGenreLinks.length - 1; i >= 0; i--) {
        if (mangaGenreLinks[i].mangaId === id) mangaGenreLinks.splice(i, 1);
      }
      for (const rawGid of req.body.genreIds) {
        const gid = Number.parseInt(String(rawGid), 10);
        if (genres.some((g) => g.id === gid)) {
          mangaGenreLinks.push({ mangaId: id, genreId: gid });
        }
      }
    }

    logActivity(req.mockUser, 'UPDATE', 'MANGA', existing.title);
    res.json({ manga: hydrateManga(existing) });
  });

  adminRouter.patch('/mangas/:id/review', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = mangas.find((m) => m.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    if (req.body?.importStatus && isValidImportStatus(req.body.importStatus)) {
      existing.importStatus = req.body.importStatus;
    }
    const nextPublished =
      req.body?.isPublished !== undefined
        ? Boolean(req.body.isPublished) && existing.importStatus === 'APPROVED'
        : existing.importStatus === 'APPROVED';
    existing.isPublished = nextPublished;
    if (!nextPublished) existing.isFeatured = false;
    existing.updatedAt = new Date();
    logActivity(req.mockUser, `REVIEW_${existing.importStatus}`, 'MANGA', existing.title);
    res.json({ manga: hydrateManga(existing) });
  });

  adminRouter.post('/mangas/:id/takedown', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = mangas.find((m) => m.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : 'Permintaan penghapusan konten hak cipta / takedown.';
    existing.importStatus = 'TAKEDOWN';
    existing.isPublished = false;
    existing.isFeatured = false;
    existing.coverUrl = null;
    existing.attribution = `[TAKEDOWN ${new Date().toISOString().slice(0, 10)}] ${reason}`;
    existing.updatedAt = new Date();
    logActivity(req.mockUser, 'TAKEDOWN', 'MANGA', existing.title);
    res.json({ manga: hydrateManga(existing) });
  });

  adminRouter.post('/mangas/:id/sync', async (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = mangas.find((m) => m.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    if (existing.sourceProvider === 'mangadex' && existing.externalId && isValidMangaDexId(existing.externalId)) {
      const statsMap = await fetchMangaDexStats([existing.externalId]);
      const report = await upsertMangaDexInMemory({
        mangadexId: existing.externalId,
        preferredEnglishTitle: existing.title,
        statsMap,
        actor: req.mockUser,
      });
      res.json({ report, manga: hydrateManga(existing) });
      return;
    }
    if (existing.sourceProvider === 'smithsonian_cc0') {
      const report = await upsertSmithsonianInMemory(req.mockUser);
      res.json({ report, manga: hydrateManga(existing) });
      return;
    }
    res.status(400).json({
      error: 'Komik ini tidak memiliki sumber eksternal yang mendukung sinkronisasi otomatis.',
    });
  });

  adminRouter.get('/import/search-mangadex', async (req, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      if (q.length < 2) {
        res.status(400).json({ error: 'Kata kunci pencarian minimal 2 karakter.' });
        return;
      }
      const items = await searchMangaDex(q, 8);
      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Gagal mencari judul di MangaDex API.' });
    }
  });

  adminRouter.post('/import/mangadex', async (req: MockRequest, res) => {
    const mangadexId = typeof req.body?.mangadexId === 'string' ? req.body.mangadexId.trim() : '';
    const preferredEnglishTitle =
      typeof req.body?.preferredEnglishTitle === 'string'
        ? req.body.preferredEnglishTitle.trim()
        : undefined;
    const publishImmediately = Boolean(req.body?.publishImmediately);
    if (!isValidMangaDexId(mangadexId)) {
      res.status(400).json({ error: 'Format MangaDex External ID tidak valid.' });
      return;
    }
    const statsMap = await fetchMangaDexStats([mangadexId]);
    const report = await upsertMangaDexInMemory({
      mangadexId,
      preferredEnglishTitle,
      publishImmediately,
      statsMap,
      actor: req.mockUser,
    });
    if (report.status === 'NOT_FOUND' || report.status === 'ERROR') {
      res.status(400).json({ error: report.message || 'Impor gagal.', report });
      return;
    }
    res.status(201).json({ report });
  });

  adminRouter.post('/import/catalog', async (req: MockRequest, res) => {
    const includePublicDomainShowcase = req.body?.includePublicDomainShowcase !== false;
    const hideDemoAfterSuccess = req.body?.hideDemoAfterSuccess !== false;
    const summary = await runBatchCatalogImport({
      includePublicDomainShowcase,
      hideDemoAfterSuccess,
      actor: req.mockUser,
    });
    catalogImportDone = summary.succeededCount > 0;
    res.json({ summary });
  });

  adminRouter.patch('/demo/visibility', (req: MockRequest, res) => {
    const visible = Boolean(req.body?.visible);
    let affectedCount = 0;
    for (const m of mangas) {
      if (m.isDemo) {
        m.isPublished = visible;
        m.updatedAt = new Date();
        affectedCount++;
      }
    }
    logActivity(
      req.mockUser,
      visible ? 'RESTORE_DEMO' : 'HIDE_DEMO',
      'CATALOG',
      `${affectedCount} komik demo ${visible ? 'ditampilkan kembali (rollback)' : 'disembunyikan'}`,
    );
    res.json({ visible, affectedCount });
  });

  adminRouter.delete('/mangas/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = mangas.findIndex((m) => m.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const [deleted] = mangas.splice(idx, 1);
    for (let i = mangaGenreLinks.length - 1; i >= 0; i--) {
      if (mangaGenreLinks[i].mangaId === id) mangaGenreLinks.splice(i, 1);
    }
    const chIds = new Set(chapters.filter((c) => c.mangaId === id).map((c) => c.id));
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (chapters[i].mangaId === id) chapters.splice(i, 1);
    }
    for (let i = chapterPages.length - 1; i >= 0; i--) {
      if (chIds.has(chapterPages[i].chapterId)) chapterPages.splice(i, 1);
    }
    logActivity(req.mockUser, 'DELETE', 'MANGA', deleted.title);
    res.json({ deletedId: id });
  });

  // Genres CRUD
  adminRouter.get('/genres', (_req, res) => {
    const items = [...genres]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((g) => ({
        ...g,
        mangaCount: mangaGenreLinks.filter((l) => l.genreId === g.id).length,
      }));
    res.json({ items });
  });

  adminRouter.post('/genres', (req: MockRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;
    if (name.length < 2 || name.length > 50) {
      res.status(400).json({ error: 'Nama genre harus antara 2 hingga 50 karakter.' });
      return;
    }
    const slug = slugify(name);
    if (genres.some((g) => g.slug === slug || g.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: 'Genre dengan nama tersebut sudah ada.' });
      return;
    }
    const ts = new Date();
    const created: MockGenre = { id: nextGenreId++, name, slug, description, createdAt: ts, updatedAt: ts };
    genres.push(created);
    logActivity(req.mockUser, 'CREATE', 'GENRE', created.name);
    res.status(201).json({ genre: { ...created, mangaCount: 0 } });
  });

  adminRouter.put('/genres/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = genres.find((g) => g.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Genre tidak ditemukan.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 50) {
      res.status(400).json({ error: 'Nama genre harus antara 2 hingga 50 karakter.' });
      return;
    }
    existing.name = name;
    existing.slug = slugify(name);
    existing.description = typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;
    existing.updatedAt = new Date();
    logActivity(req.mockUser, 'UPDATE', 'GENRE', existing.name);
    res.json({ genre: existing });
  });

  adminRouter.delete('/genres/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = genres.findIndex((g) => g.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Genre tidak ditemukan.' });
      return;
    }
    const [deleted] = genres.splice(idx, 1);
    for (let i = mangaGenreLinks.length - 1; i >= 0; i--) {
      if (mangaGenreLinks[i].genreId === id) mangaGenreLinks.splice(i, 1);
    }
    logActivity(req.mockUser, 'DELETE', 'GENRE', deleted.name);
    res.json({ deletedId: id });
  });

  // Chapters CRUD
  adminRouter.get('/mangas/:mangaId/chapters', (req, res) => {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    const items = chapters
      .filter((c) => c.mangaId === mangaId)
      .sort((a, b) => b.chapterNumber - a.chapterNumber)
      .map((ch) => ({
        ...ch,
        pageCount: chapterPages.filter((p) => p.chapterId === ch.id).length,
      }));
    res.json({ items });
  });

  adminRouter.post('/mangas/:mangaId/chapters', (req: MockRequest, res) => {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    const manga = mangas.find((m) => m.id === mangaId);
    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }
    const chapterNumber = Number(req.body?.chapterNumber);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const publishedAt = req.body?.publishedAt ? new Date(req.body.publishedAt) : new Date();
    if (!Number.isFinite(chapterNumber) || chapterNumber < 0 || title.length < 2) {
      res.status(400).json({ error: 'Nomor chapter dan judul wajib valid.' });
      return;
    }
    if (chapters.some((c) => c.mangaId === mangaId && c.chapterNumber === chapterNumber)) {
      res.status(409).json({ error: 'Nomor chapter tersebut sudah ada pada komik ini.' });
      return;
    }
    const created: MockChapter = {
      id: nextChapterId++,
      mangaId,
      chapterNumber,
      volume: null,
      title,
      publishedAt,
      viewsCount: 0,
      sourceProvider: 'manual',
      externalId: null,
      externalUrl: null,
      scanlationGroup: null,
      readMode: 'reader',
      attribution: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    chapters.push(created);
    manga.updatedAt = new Date();
    logActivity(req.mockUser, 'CREATE', 'CHAPTER', `${manga.title} — Chapter ${chapterNumber}`);
    res.status(201).json({ chapter: { ...created, pageCount: 0 } });
  });

  adminRouter.put('/chapters/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = chapters.find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }
    const chapterNumber = req.body?.chapterNumber !== undefined ? Number(req.body.chapterNumber) : existing.chapterNumber;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
    if (!Number.isFinite(chapterNumber) || chapterNumber < 0 || title.length < 2) {
      res.status(400).json({ error: 'Nomor chapter dan judul wajib valid.' });
      return;
    }
    existing.chapterNumber = chapterNumber;
    existing.title = title;
    if (req.body?.publishedAt) existing.publishedAt = new Date(req.body.publishedAt);
    existing.updatedAt = new Date();
    logActivity(req.mockUser, 'UPDATE', 'CHAPTER', `Chapter ${chapterNumber}: ${title}`);
    res.json({ chapter: existing });
  });

  adminRouter.delete('/chapters/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = chapters.findIndex((c) => c.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }
    const [deleted] = chapters.splice(idx, 1);
    for (let i = chapterPages.length - 1; i >= 0; i--) {
      if (chapterPages[i].chapterId === id) chapterPages.splice(i, 1);
    }
    logActivity(req.mockUser, 'DELETE', 'CHAPTER', `Chapter ${deleted.chapterNumber}`);
    res.json({ deletedId: id });
  });

  // Pages CRUD
  adminRouter.get('/chapters/:chapterId/pages', (req, res) => {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    const items = chapterPages
      .filter((p) => p.chapterId === chapterId)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    res.json({ items });
  });

  adminRouter.post('/chapters/:chapterId/pages/upload', (_req, res) => {
    res.status(400).json({
      error:
        'Upload file binary dinonaktifkan pada deployment serverless. Tambahkan halaman menggunakan URL gambar eksternal (HTTPS) yang valid.',
    });
  });

  adminRouter.post('/chapters/:chapterId/pages', (req: MockRequest, res) => {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    if (!chapters.some((c) => c.id === chapterId)) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }
    if (!isSafeImageUrl(imageUrl)) {
      res.status(400).json({ error: 'URL gambar halaman tidak valid.' });
      return;
    }
    const existingNums = chapterPages.filter((p) => p.chapterId === chapterId).map((p) => p.pageNumber);
    const nextPageNum = (existingNums.length ? Math.max(...existingNums) : 0) + 1;
    const created: MockPage = {
      id: nextPageId++,
      chapterId,
      pageNumber: nextPageNum,
      imageUrl,
      caption: typeof req.body?.caption === 'string' ? req.body.caption.trim() || null : null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    chapterPages.push(created);
    res.status(201).json({ page: created });
  });

  adminRouter.put('/chapters/:chapterId/pages/reorder', (req: MockRequest, res) => {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    const current = chapterPages.filter((p) => p.chapterId === chapterId);
    const validation = validateStrictPageReorder(current, req.body?.pageIds);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    for (const item of validation.normalized) {
      const target = chapterPages.find((p) => p.id === item.id);
      if (target) {
        target.pageNumber = item.pageNumber;
        target.updatedAt = new Date();
      }
    }
    const items = chapterPages
      .filter((p) => p.chapterId === chapterId)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    res.json({ items });
  });

  adminRouter.put('/pages/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const existing = chapterPages.find((p) => p.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Halaman tidak ditemukan.' });
      return;
    }
    if (typeof req.body?.imageUrl === 'string' && isSafeImageUrl(req.body.imageUrl)) {
      existing.imageUrl = req.body.imageUrl.trim();
    }
    if (req.body?.caption !== undefined) {
      existing.caption = typeof req.body.caption === 'string' ? req.body.caption.trim() || null : null;
    }
    existing.updatedAt = new Date();
    res.json({ page: existing });
  });

  adminRouter.delete('/pages/:id', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const idx = chapterPages.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Halaman tidak ditemukan.' });
      return;
    }
    const [deleted] = chapterPages.splice(idx, 1);
    const remaining = chapterPages
      .filter((p) => p.chapterId === deleted.chapterId)
      .sort((a, b) => a.pageNumber - b.pageNumber);
    remaining.forEach((p, i) => {
      p.pageNumber = i + 1;
    });
    res.json({ deletedId: id });
  });

  // Users management
  adminRouter.get('/users', (req, res) => {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const filtered = q
      ? users.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      : users;
    const items = [...filtered]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((u) => ({
        ...toSafeUser(u),
        bookmarkCount: bookmarks.filter((b) => b.userId === u.id).length,
      }));
    res.json({ items });
  });

  adminRouter.patch('/users/:id/status', (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const isActive = Boolean(req.body?.isActive);
    if (id === req.mockUser?.id && !isActive) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun administrator Anda sendiri.' });
      return;
    }
    const target = users.find((u) => u.id === id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    target.isActive = isActive;
    target.updatedAt = new Date();
    if (!isActive) {
      revokeUserSessions(target.id);
    }
    logActivity(req.mockUser, isActive ? 'ACTIVATE' : 'DEACTIVATE', 'USER', target.email);
    res.json({ user: toSafeUser(target) });
  });

  adminRouter.post('/users/:id/reset-password', async (req: MockRequest, res) => {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(newPassword);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    const target = users.find((u) => u.id === id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    target.passwordHash = await hashPassword(newPassword);
    target.updatedAt = new Date();
    revokeUserSessions(target.id);
    logActivity(req.mockUser, 'RESET_PASSWORD', 'USER', `Reset password manual untuk ${target.email}`);
    res.json({
      message: `Password untuk ${target.email} berhasil diatur ulang dan seluruh sesi lama telah dikeluarkan.`,
      user: toSafeUser(target),
    });
  });

  adminRouter.post('/covers/backfill', async (req: MockRequest, res) => {
    await ensureRealCatalogLoaded();
    const forceAll = req.body?.forceAll === true;
    const targets = mangas.filter(
      (m) => m.sourceProvider === 'mangadex' && (forceAll || !m.coverUrl || !m.coverSourceUrl),
    );
    let updated = 0;
    let failed = 0;
    const details: Array<{ title: string; status: string; coverUrl: string | null }> = [];
    for (const m of targets) {
      if (!m.externalId || !isValidMangaDexId(m.externalId)) {
        failed += 1;
        details.push({ title: m.title, status: 'INVALID_ID', coverUrl: m.coverUrl });
        continue;
      }
      try {
        const raw = await fetchMangaDexById(m.externalId);
        if (!raw) {
          failed += 1;
          details.push({ title: m.title, status: 'NOT_FOUND', coverUrl: m.coverUrl });
          continue;
        }
        const mapped = mapMangaDexPayload(raw, m.title);
        if (!mapped.coverUrl) {
          failed += 1;
          m.importStatus = 'NEEDS_REVIEW';
          m.lastSyncedAt = new Date();
          m.updatedAt = new Date();
          details.push({ title: m.title, status: 'NEEDS_REVIEW', coverUrl: null });
          continue;
        }
        m.coverUrl = mapped.coverUrl;
        m.coverSourceUrl = mapped.coverSourceUrl;
        m.importStatus = 'APPROVED';
        m.lastSyncedAt = new Date();
        m.updatedAt = new Date();
        updated += 1;
        details.push({ title: m.title, status: 'UPDATED', coverUrl: m.coverUrl });
      } catch {
        failed += 1;
        details.push({ title: m.title, status: 'ERROR', coverUrl: m.coverUrl });
      }
    }
    logActivity(
      req.mockUser,
      'BACKFILL_COVERS',
      'CATALOG',
      `Backfill cover MangaDex: ${updated}/${targets.length} diperbarui, ${failed} gagal`,
    );
    res.json({ summary: { checked: targets.length, updated, failed, details } });
  });

  router.use('/admin', adminRouter);

  return router;
}
