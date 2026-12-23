import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { INITIAL_GENRES, INITIAL_MANGAS } from '../db/seed.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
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
  fetchMangaDexById,
  fetchMangaDexFeedChapters,
  fetchMangaDexStats,
  type ImportedComicReportItem,
  searchMangaDex,
} from './catalogImporter.ts';
import {
  getSessionSecretStatus,
  hashPassword,
  safeEqualStrings,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../utils/crypto.ts';
import {
  detectImageMimeFromMagicBytes,
  isAllowedUploadFile,
} from '../utils/serverUpload.ts';
import { getStorageConfigSummary, imageStorage } from '../utils/storage.ts';
import {
  isSafeExternalUrl,
  isSafeImageUrl,
  isValidComicStatus,
  isValidComicType,
  isValidEmail,
  isValidImportStatus,
  MAX_UPLOAD_BYTES,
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
}

function toSafeUser(u: MockUser) {
  return {
    id: u.id,
    uid: u.uid,
    name: u.name,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt,
  };
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `mt_session=${encodeURIComponent(token)}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    'mt_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned',
  );
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 30 },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedUploadFile(file.mimetype, file.originalname)) {
      cb(new Error('Tipe atau ekstensi file tidak diizinkan. Hanya gambar PNG, JPG, WEBP, atau GIF.'));
      return;
    }
    cb(null, true);
  },
});

async function saveValidatedImage(file: Express.Multer.File): Promise<string> {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new Error('File gambar kosong.');
  }
  if (file.size > MAX_UPLOAD_BYTES || file.buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran file gambar maksimal 5 MB.');
  }
  if (!isAllowedUploadFile(file.mimetype, file.originalname)) {
    throw new Error('Tipe atau ekstensi file tidak diizinkan. Hanya gambar PNG, JPG, WEBP, atau GIF.');
  }
  const detected = detectImageMimeFromMagicBytes(file.buffer);
  if (!detected) {
    throw new Error('Konten file bukan gambar PNG, JPG, WEBP, atau GIF yang valid.');
  }
  const filename = `${Date.now()}-${crypto.randomUUID()}${detected.ext}`;
  const stored = await imageStorage.saveImage({
    buffer: file.buffer,
    filename,
    contentType: detected.mime,
  });
  return stored.url;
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

  const users: MockUser[] = [];
  const genres: MockGenre[] = [];
  const mangas: MockManga[] = [];
  const mangaGenreLinks: Array<{ mangaId: number; genreId: number }> = [];
  const chapters: MockChapter[] = [];
  const chapterPages: MockPage[] = [];
  const bookmarks: MockBookmark[] = [];
  const activityLogs: MockActivity[] = [];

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

  async function resolveUserFromToken(token: string): Promise<MockRequest['mockUser'] | null> {
    const session = verifySessionToken(token);
    if (session) {
      const found = users.find((u) => u.id === session.sub);
      if (!found || !found.isActive) return null;
      return toSafeUser(found);
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = (decoded.email ?? '').trim().toLowerCase();
      if (!email || decoded.email_verified !== true) return null;
      const displayName = (decoded.name || email.split('@')[0] || 'Pembaca').slice(0, 80);

      let found = users.find((u) => u.uid === decoded.uid) ?? users.find((u) => u.email === email);
      if (found) {
        if (!found.isActive) return null;
        found.uid = decoded.uid;
        found.updatedAt = new Date();
        return toSafeUser(found);
      }

      found = {
        id: nextUserId++,
        uid: decoded.uid,
        name: displayName,
        email,
        passwordHash: null,
        role: 'USER',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      users.push(found);
      return toSafeUser(found);
    } catch {
      return null;
    }
  }

  async function optionalAuth(req: MockRequest, _res: Response, next: NextFunction) {
    const { token } = extractRequestToken(req);
    if (token) {
      const user = await resolveUserFromToken(token);
      if (user) req.mockUser = user;
    }
    next();
  }

  async function requireAuth(req: MockRequest, res: Response, next: NextFunction) {
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      res.status(401).json({ error: 'Silakan login terlebih dahulu untuk mengakses fitur ini.' });
      return;
    }
    if (viaCookie && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Permintaan ditolak oleh validasi keamanan CSRF.' });
      return;
    }
    const user = await resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid, kedaluwarsa, atau akun dinonaktifkan.' });
      return;
    }
    req.mockUser = user;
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
    const session = getSessionSecretStatus();
    const storage = getStorageConfigSummary();
    res.json({
      status: 'ok',
      environment: isProd ? 'production' : 'development',
      database: 'in-memory-verified-catalog',
      realCatalogLoaded: catalogImportDone,
      totalMangas: mangas.length,
      publishedRealMangas: mangas.filter((m) => !m.isDemo && isPublicManga(m)).length,
      sessionSecretConfigured: session.configured && session.meetsMinEntropy,
      storageProvider: storage.provider,
      adminInitialized: users.some((u) => u.role === 'ADMIN'),
      bootstrapPasscodeConfigured: (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim().length > 0,
    });
  });

  // Auth routes
  router.get('/auth/status', (_req, res) => {
    const hasAdmin = users.some((u) => u.role === 'ADMIN');
    const envPasscode = (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim();
    res.json({
      hasAdmin,
      bootstrapAvailable: !hasAdmin,
      requiresPasscode: !hasAdmin && envPasscode.length > 0,
    });
  });

  router.post('/auth/register', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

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

    const token = signSessionToken({ sub: created.id, email: created.email, role: 'USER' });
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

    const token = signSessionToken({ sub: found.id, email: found.email, role: found.role });
    setSessionCookie(res, token);
    res.json({ token, user: toSafeUser(found) });
  });

  router.post('/auth/admin-setup', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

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

    const envPasscode = (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim();
    if (envPasscode.length > 0 && (!passcode || !safeEqualStrings(passcode, envPasscode))) {
      res.status(403).json({ error: 'Passcode aktivasi administrator tidak valid.' });
      return;
    }

    if (users.some((u) => u.role === 'ADMIN')) {
      res.status(403).json({
        error: 'Akun administrator sudah aktif. Mekanisme bootstrap telah dinonaktifkan secara permanen.',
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

    const token = signSessionToken({ sub: created.id, email: created.email, role: 'ADMIN' });
    setSessionCookie(res, token);
    res.status(201).json({ token, user: toSafeUser(created) });
  });

  router.post('/auth/firebase-sync', requireAuth, (req: MockRequest, res) => {
    res.json({ user: req.mockUser });
  });

  router.get('/auth/session', optionalAuth, (req: MockRequest, res) => {
    if (!req.mockUser) {
      res.json({ user: null, token: null });
      return;
    }
    const token = signSessionToken({
      sub: req.mockUser.id,
      email: req.mockUser.email,
      role: req.mockUser.role,
    });
    res.json({ user: req.mockUser, token });
  });

  router.get('/auth/me', requireAuth, (req: MockRequest, res) => {
    const user = req.mockUser!;
    const token = signSessionToken({ sub: user.id, email: user.email, role: user.role });
    res.json({ user, token });
  });

  router.post('/auth/logout', (req, res) => {
    const { viaCookie } = extractRequestToken(req);
    if (viaCookie && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Permintaan logout ditolak oleh validasi keamanan CSRF.' });
      return;
    }
    clearSessionCookie(res);
    res.json({ message: 'Logout berhasil.' });
  });

  // Public comic routes
  router.get('/home', async (_req, res) => {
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
    const recommended = hydrated.filter((m) => m.isRecommended).slice(0, 6);

    const publicIds = new Set(publicMangas.map((m) => m.id));
    const genresWithCount = [...genres]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((g) => ({
        ...g,
        mangaCount: mangaGenreLinks.filter((l) => l.genreId === g.id && publicIds.has(l.mangaId))
          .length,
      }));
    const activeGenres = genresWithCount.filter((g) => g.mangaCount > 0);

    res.json({
      featured,
      trending,
      popular,
      latestUpdates,
      recommended: recommended.length > 0 ? recommended : hydrated.slice(0, 6),
      genres: activeGenres.length > 0 ? activeGenres : genresWithCount,
    });
  });

  router.get('/genres', async (_req, res) => {
    await ensureRealCatalogLoaded();
    const publicIds = new Set(mangas.filter(isPublicManga).map((m) => m.id));
    const all = [...genres]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((g) => ({
        ...g,
        mangaCount: mangaGenreLinks.filter((l) => l.genreId === g.id && publicIds.has(l.mangaId))
          .length,
      }));
    const populated = all.filter((g) => g.mangaCount > 0);
    res.json({ genres: populated.length > 0 ? populated : all });
  });

  router.get('/mangas', async (req, res) => {
    await ensureRealCatalogLoaded();
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const type = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';
    const genreSlug = typeof req.query['genre'] === 'string' ? req.query['genre'].trim() : '';
    const status = typeof req.query['status'] === 'string' ? req.query['status'].trim() : '';
    const sort = typeof req.query['sort'] === 'string' ? req.query['sort'].trim() : 'popular';
    const page = Math.max(1, Number.parseInt(String(req.query['page'] ?? '1'), 10) || 1);
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query['limit'] ?? '12'), 10) || 12));

    let filtered = mangas.filter(isPublicManga);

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
    if (genreSlug) {
      const targetGenre = genres.find((g) => g.slug === genreSlug);
      if (!targetGenre) {
        res.json({ items: [], pagination: { page, limit, total: 0, totalPages: 0 } });
        return;
      }
      const matchingIds = new Set(
        mangaGenreLinks.filter((l) => l.genreId === targetGenre.id).map((l) => l.mangaId),
      );
      filtered = filtered.filter((m) => matchingIds.has(m.id));
    }

    filtered.sort((a, b) => {
      if (sort === 'latest') return b.updatedAt.getTime() - a.updatedAt.getTime();
      if (sort === 'rating') return b.rating - a.rating;
      if (sort === 'title') return a.title.localeCompare(b.title);
      return b.viewsCount - a.viewsCount;
    });

    const total = filtered.length;
    const paged = filtered.slice((page - 1) * limit, page * limit).map(hydrateManga);
    res.json({
      items: paged,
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

    res.json({
      manga: { ...manga, genres: mangaGenres },
      chapters: mangaChapters,
      isBookmarked,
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
        totalUsers: users.length,
        totalGenres: genres.length,
        totalChapters: chapters.length,
        totalPages: chapterPages.length,
        totalBookmarks: bookmarks.length,
      },
      recentMangas,
      recentActivities: activityLogs.slice(0, 12),
    });
  });

  adminRouter.post('/upload', upload.single('image'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Tidak ada file gambar yang diunggah.' });
        return;
      }
      const url = await saveValidatedImage(req.file);
      res.status(201).json({ url });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Gagal mengunggah gambar.' });
    }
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

  adminRouter.post('/chapters/:chapterId/pages/upload', upload.array('images', 30), async (req: MockRequest, res) => {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    if (!chapters.some((c) => c.id === chapterId)) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu file gambar untuk diunggah.' });
      return;
    }
    try {
      const existingNums = chapterPages.filter((p) => p.chapterId === chapterId).map((p) => p.pageNumber);
      let nextPageNum = (existingNums.length ? Math.max(...existingNums) : 0) + 1;
      const inserted: MockPage[] = [];
      for (const file of files) {
        const url = await saveValidatedImage(file);
        const page: MockPage = {
          id: nextPageId++,
          chapterId,
          pageNumber: nextPageNum,
          imageUrl: url,
          caption: `Halaman ${nextPageNum}`,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        nextPageNum++;
        chapterPages.push(page);
        inserted.push(page);
      }
      res.status(201).json({ pages: inserted });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Gagal mengunggah halaman.' });
    }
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
    logActivity(req.mockUser, isActive ? 'ACTIVATE' : 'DEACTIVATE', 'USER', target.email);
    res.json({ user: toSafeUser(target) });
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
