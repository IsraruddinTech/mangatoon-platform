import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { asc, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  bookmarks,
  chapterPages,
  chapters,
  genres,
  mangaGenres,
  mangaReviews,
  mangas,
  users,
} from '../../db/schema.ts';
import { ensureSeeded } from '../../db/seed.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  isSafeExternalUrl,
  isSafeImageUrl,
  isValidComicStatus,
  isValidComicType,
  isValidImportStatus,
  MAX_UPLOAD_BYTES,
  slugify,
  validateStrictPageReorder,
} from '../../utils/validation.ts';
import {
  detectImageMimeFromMagicBytes,
  isAllowedUploadFile,
} from '../../utils/serverUpload.ts';
import { imageStorage } from '../../utils/storage.ts';
import {
  isValidMangaDexId,
  parseManualOverrideFields,
  serializeManualOverrideFields,
} from '../../utils/catalogMapper.ts';
import {
  backfillMissingCovers,
  fetchMangaDexStats,
  importCuratedRealCatalog,
  searchMangaDex,
  upsertMangaDexComic,
  upsertSmithsonianHokusaiCC0,
} from '../catalogImporter.ts';
import { hydrateMangas } from './comics.ts';

const router = Router();

function getPgErrorCode(error: unknown): string | undefined {
  return (
    (error as { code?: string; cause?: { code?: string } })?.code ||
    (error as { cause?: { code?: string } })?.cause?.code
  );
}

class UploadValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'UploadValidationError';
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 30,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedUploadFile(file.mimetype, file.originalname)) {
      cb(
        new UploadValidationError(
          'Tipe atau ekstensi file tidak diizinkan. Hanya gambar PNG, JPG, WEBP, atau GIF.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

function validateImageBuffer(file: Express.Multer.File): { mime: string; ext: string } {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new UploadValidationError('File gambar kosong.');
  }
  if (file.size > MAX_UPLOAD_BYTES || file.buffer.length > MAX_UPLOAD_BYTES) {
    throw new UploadValidationError('Ukuran file gambar maksimal 5 MB.');
  }
  if (!isAllowedUploadFile(file.mimetype, file.originalname)) {
    throw new UploadValidationError(
      'Tipe atau ekstensi file tidak diizinkan. Hanya gambar PNG, JPG, WEBP, atau GIF.',
    );
  }
  const detected = detectImageMimeFromMagicBytes(file.buffer);
  if (!detected) {
    throw new UploadValidationError(
      'Konten file bukan gambar PNG, JPG, WEBP, atau GIF yang valid.',
    );
  }
  return detected;
}

async function storeValidatedImage(
  file: Express.Multer.File,
  detected: { mime: string; ext: string },
): Promise<string> {
  const filename = `${Date.now()}-${crypto.randomUUID()}${detected.ext}`;
  const stored = await imageStorage.saveImage({
    buffer: file.buffer,
    filename,
    contentType: detected.mime,
  });
  return stored.url;
}

async function saveValidatedImage(file: Express.Multer.File): Promise<string> {
  const detected = validateImageBuffer(file);
  return storeValidatedImage(file, detected);
}

// Deletes managed uploaded files only when zero DB records still reference them.
// Demo assets (/src/assets/*, /api/demo-pages/*) and external URLs are never touched.
async function cleanupUnusedManagedImages(urls: Array<string | null | undefined>): Promise<void> {
  const managedUrls = Array.from(
    new Set(
      urls.filter(
        (u): u is string => typeof u === 'string' && Boolean(imageStorage.extractManagedFilename(u)),
      ),
    ),
  );
  if (managedUrls.length === 0) return;

  for (const url of managedUrls) {
    try {
      const [[mangaRef], [pageRef]] = await Promise.all([
        db
          .select({ id: mangas.id })
          .from(mangas)
          .where(or(eq(mangas.coverUrl, url), eq(mangas.bannerUrl, url)))
          .limit(1),
        db
          .select({ id: chapterPages.id })
          .from(chapterPages)
          .where(eq(chapterPages.imageUrl, url))
          .limit(1),
      ]);
      if (!mangaRef && !pageRef) {
        await imageStorage.deleteByUrl(url);
      }
    } catch (err) {
      console.error('Orphan upload cleanup failed:', err);
    }
  }
}

async function logAdminActivity(
  req: AuthRequest,
  action: string,
  entityType: string,
  entityName: string,
) {
  try {
    await db.insert(activityLogs).values({
      actorId: req.authUser?.id ?? null,
      actorName: req.authUser?.name ?? 'Admin',
      action,
      entityType,
      entityName,
    });
  } catch (err) {
    console.error('Activity log insert failed:', err);
  }
}

router.use(requireAuth, requireAdmin);

// A. DASHBOARD OVERVIEW
router.get('/overview', async (_req, res) => {
  try {
    await ensureSeeded();

    const [
      [{ value: totalMangas }],
      [{ value: totalMangaType }],
      [{ value: totalManhwaType }],
      [{ value: totalManhuaType }],
      [{ value: totalUsers }],
      [{ value: totalGenres }],
      [{ value: totalChapters }],
      [{ value: totalPages }],
      [{ value: totalBookmarks }],
      [{ value: totalReviews }],
      recentMangaRows,
      recentActivities,
    ] = await Promise.all([
      db.select({ value: count() }).from(mangas),
      db.select({ value: count() }).from(mangas).where(eq(mangas.type, 'Manga')),
      db.select({ value: count() }).from(mangas).where(eq(mangas.type, 'Manhwa')),
      db.select({ value: count() }).from(mangas).where(eq(mangas.type, 'Manhua')),
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(genres),
      db.select({ value: count() }).from(chapters),
      db.select({ value: count() }).from(chapterPages),
      db.select({ value: count() }).from(bookmarks),
      db.select({ value: count() }).from(mangaReviews),
      db.select().from(mangas).orderBy(desc(mangas.createdAt)).limit(6),
      db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(12),
    ]);

    const recentMangas = await hydrateMangas(recentMangaRows);

    res.json({
      stats: {
        totalMangas,
        totalManga: totalMangaType,
        totalManhwa: totalManhwaType,
        totalManhua: totalManhuaType,
        totalUsers,
        totalGenres,
        totalChapters,
        totalPages,
        totalBookmarks,
        totalReviews,
      },
      recentMangas,
      recentActivities,
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Gagal memuat statistik dashboard admin.' });
  }
});

// FILE UPLOAD (Single Cover / Banner / Page replacement)
router.post('/upload', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Tidak ada file gambar yang diunggah.' });
      return;
    }
    const url = await saveValidatedImage(req.file);
    res.status(201).json({ url });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengunggah gambar.';
    res.status(400).json({ error: message });
  }
});

// B. MANAGEMENT MANGA
router.get('/mangas', async (_req, res) => {
  try {
    await ensureSeeded();
    const rows = await db.select().from(mangas).orderBy(desc(mangas.updatedAt));
    const items = await hydrateMangas(rows);
    res.json({ items });
  } catch (error) {
    console.error('Admin fetch mangas failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar komik.' });
  }
});

router.post('/mangas', async (req: AuthRequest, res) => {
  try {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const alternativeTitle =
      typeof req.body?.alternativeTitle === 'string' ? req.body.alternativeTitle.trim() : null;
    const synopsis = typeof req.body?.synopsis === 'string' ? req.body.synopsis.trim() : '';
    const type = req.body?.type;
    const author = typeof req.body?.author === 'string' ? req.body.author.trim() : '';
    const artist = typeof req.body?.artist === 'string' ? req.body.artist.trim() : null;
    const status = req.body?.status ?? 'Ongoing';
    const coverUrl =
      typeof req.body?.coverUrl === 'string' ? req.body.coverUrl.trim() : '';
    const bannerUrl =
      typeof req.body?.bannerUrl === 'string' && req.body.bannerUrl.trim()
        ? req.body.bannerUrl.trim()
        : null;
    const rating = Math.min(5, Math.max(0, Number(req.body?.rating ?? 4.5) || 4.5));
    const isFeatured = Boolean(req.body?.isFeatured);
    const isRecommended = Boolean(req.body?.isRecommended);
    const genreIds: number[] = Array.isArray(req.body?.genreIds)
      ? Array.from(
          new Set(
            req.body.genreIds
              .map((g: unknown) => Number.parseInt(String(g), 10))
              .filter((n: number) => Number.isInteger(n) && n > 0),
          ),
        )
      : [];

    if (title.length < 2) {
      res.status(400).json({ error: 'Judul komik minimal 2 karakter.' });
      return;
    }
    if (synopsis.length < 10) {
      res.status(400).json({ error: 'Sinopsis komik minimal 10 karakter.' });
      return;
    }
    if (!isValidComicType(type)) {
      res.status(400).json({ error: 'Jenis komik harus Manga, Manhwa, atau Manhua.' });
      return;
    }
    if (!isValidComicStatus(status)) {
      res.status(400).json({ error: 'Status komik harus Ongoing atau Completed.' });
      return;
    }
    if (author.length < 2) {
      res.status(400).json({ error: 'Nama author wajib diisi.' });
      return;
    }
    if (!isSafeImageUrl(coverUrl)) {
      res.status(400).json({ error: 'URL atau unggahan cover komik tidak valid.' });
      return;
    }
    if (bannerUrl && !isSafeImageUrl(bannerUrl)) {
      res.status(400).json({ error: 'URL banner komik tidak valid.' });
      return;
    }

    if (genreIds.length > 0) {
      const validGenres = await db
        .select({ id: genres.id })
        .from(genres)
        .where(inArray(genres.id, genreIds));
      if (validGenres.length !== genreIds.length) {
        res.status(400).json({ error: 'Terdapat ID genre yang tidak ditemukan di database.' });
        return;
      }
    }

    let slug = slugify(title);
    const [existingSlug] = await db
      .select({ id: mangas.id })
      .from(mangas)
      .where(eq(mangas.slug, slug))
      .limit(1);
    if (existingSlug) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(mangas)
        .values({
          title,
          slug,
          alternativeTitle: alternativeTitle || null,
          synopsis,
          type,
          author,
          artist: artist || null,
          status,
          coverUrl,
          bannerUrl,
          rating,
          isFeatured,
          isRecommended,
        })
        .returning();

      if (inserted && genreIds.length > 0) {
        await tx
          .insert(mangaGenres)
          .values(genreIds.map((genreId) => ({ mangaId: inserted.id, genreId })))
          .onConflictDoNothing();
      }
      return inserted;
    });

    if (!created) {
      res.status(500).json({ error: 'Gagal menyimpan komik baru.' });
      return;
    }

    await logAdminActivity(req, 'CREATE', 'MANGA', created.title);
    const [hydrated] = await hydrateMangas([created]);
    res.status(201).json({ manga: hydrated });
  } catch (error) {
    if (getPgErrorCode(error) === '23503') {
      res.status(400).json({ error: 'Relasi genre tidak valid.' });
      return;
    }
    console.error('Admin create manga failed:', error);
    res.status(500).json({ error: 'Gagal menambahkan komik baru.' });
  }
});

router.put('/mangas/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
    const alternativeTitle =
      typeof req.body?.alternativeTitle === 'string'
        ? req.body.alternativeTitle.trim() || null
        : existing.alternativeTitle;
    const synopsis =
      req.body?.synopsis !== undefined
        ? typeof req.body.synopsis === 'string' && req.body.synopsis.trim()
          ? req.body.synopsis.trim()
          : null
        : existing.synopsis;
    const type = req.body?.type ?? existing.type;
    const countryOfOrigin =
      req.body?.countryOfOrigin !== undefined
        ? typeof req.body.countryOfOrigin === 'string' && req.body.countryOfOrigin.trim()
          ? req.body.countryOfOrigin.trim()
          : null
        : existing.countryOfOrigin;
    const author =
      req.body?.author !== undefined
        ? typeof req.body.author === 'string' && req.body.author.trim()
          ? req.body.author.trim()
          : null
        : existing.author;
    const artist =
      typeof req.body?.artist === 'string' ? req.body.artist.trim() || null : existing.artist;
    const status = req.body?.status ?? existing.status;
    const publicationYear =
      req.body?.publicationYear !== undefined
        ? req.body.publicationYear === null || req.body.publicationYear === ''
          ? null
          : Number.parseInt(String(req.body.publicationYear), 10)
        : existing.publicationYear;
    const coverUrl =
      req.body?.coverUrl !== undefined
        ? typeof req.body.coverUrl === 'string' && req.body.coverUrl.trim()
          ? req.body.coverUrl.trim()
          : null
        : existing.coverUrl;
    const coverSourceUrl =
      req.body?.coverSourceUrl !== undefined
        ? typeof req.body.coverSourceUrl === 'string' && req.body.coverSourceUrl.trim()
          ? req.body.coverSourceUrl.trim()
          : null
        : existing.coverSourceUrl;
    const sourceUrl =
      req.body?.sourceUrl !== undefined
        ? typeof req.body.sourceUrl === 'string' && req.body.sourceUrl.trim()
          ? req.body.sourceUrl.trim()
          : null
        : existing.sourceUrl;
    const officialUrl =
      req.body?.officialUrl !== undefined
        ? typeof req.body.officialUrl === 'string' && req.body.officialUrl.trim()
          ? req.body.officialUrl.trim()
          : null
        : existing.officialUrl;
    const attribution =
      req.body?.attribution !== undefined
        ? typeof req.body.attribution === 'string' && req.body.attribution.trim()
          ? req.body.attribution.trim()
          : null
        : existing.attribution;
    const bannerUrl =
      req.body?.bannerUrl !== undefined
        ? typeof req.body.bannerUrl === 'string' && req.body.bannerUrl.trim()
          ? req.body.bannerUrl.trim()
          : null
        : existing.bannerUrl;
    const rating =
      req.body?.rating !== undefined
        ? Math.min(5, Math.max(0, Number(req.body.rating) || 0))
        : existing.rating;
    const isFeatured =
      req.body?.isFeatured !== undefined ? Boolean(req.body.isFeatured) : existing.isFeatured;
    const isRecommended =
      req.body?.isRecommended !== undefined
        ? Boolean(req.body.isRecommended)
        : existing.isRecommended;
    const isPublished =
      req.body?.isPublished !== undefined ? Boolean(req.body.isPublished) : existing.isPublished;
    const importStatus =
      req.body?.importStatus !== undefined ? req.body.importStatus : existing.importStatus;

    if (title.length < 2) {
      res.status(400).json({ error: 'Judul komik minimal 2 karakter.' });
      return;
    }
    if (!isValidComicType(type) || !isValidComicStatus(status)) {
      res.status(400).json({ error: 'Jenis atau status komik tidak valid.' });
      return;
    }
    if (!isValidImportStatus(importStatus)) {
      res.status(400).json({ error: 'Status verifikasi impor tidak valid.' });
      return;
    }
    if (
      publicationYear !== null &&
      (!Number.isInteger(publicationYear) || publicationYear < 1800 || publicationYear > 2100)
    ) {
      res.status(400).json({ error: 'Tahun publikasi tidak valid.' });
      return;
    }
    if ((coverUrl && !isSafeImageUrl(coverUrl)) || (bannerUrl && !isSafeImageUrl(bannerUrl))) {
      res.status(400).json({ error: 'URL gambar cover atau banner tidak valid.' });
      return;
    }
    if (
      (sourceUrl && !isSafeExternalUrl(sourceUrl)) ||
      (officialUrl && !isSafeExternalUrl(officialUrl)) ||
      (coverSourceUrl && !isSafeExternalUrl(coverSourceUrl))
    ) {
      res.status(400).json({ error: 'URL sumber eksternal harus menggunakan http/https yang valid.' });
      return;
    }

    // Track fields manually edited by admin so future metadata sync never overwrites them
    const overrides = parseManualOverrideFields(existing.manualOverrideFields);
    const trackField = (field: string, prevVal: unknown, nextVal: unknown) => {
      if (prevVal !== nextVal) overrides.add(field);
    };
    trackField('title', existing.title, title);
    trackField('alternativeTitle', existing.alternativeTitle, alternativeTitle);
    trackField('synopsis', existing.synopsis, synopsis);
    trackField('type', existing.type, type);
    trackField('countryOfOrigin', existing.countryOfOrigin, countryOfOrigin);
    trackField('author', existing.author, author);
    trackField('artist', existing.artist, artist);
    trackField('status', existing.status, status);
    trackField('publicationYear', existing.publicationYear, publicationYear);
    trackField('coverUrl', existing.coverUrl, coverUrl);
    trackField('coverSourceUrl', existing.coverSourceUrl, coverSourceUrl);
    trackField('sourceUrl', existing.sourceUrl, sourceUrl);
    trackField('officialUrl', existing.officialUrl, officialUrl);
    trackField('attribution', existing.attribution, attribution);
    const manualOverrideFields = serializeManualOverrideFields(overrides);

    const hasGenreIds = Array.isArray(req.body?.genreIds);
    const genreIds: number[] = hasGenreIds
      ? Array.from(
          new Set(
            req.body.genreIds
              .map((g: unknown) => Number.parseInt(String(g), 10))
              .filter((n: number) => Number.isInteger(n) && n > 0),
          ),
        )
      : [];

    if (hasGenreIds && genreIds.length > 0) {
      const validGenres = await db
        .select({ id: genres.id })
        .from(genres)
        .where(inArray(genres.id, genreIds));
      if (validGenres.length !== genreIds.length) {
        res.status(400).json({ error: 'Terdapat ID genre yang tidak ditemukan di database.' });
        return;
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(mangas)
        .set({
          title,
          alternativeTitle,
          synopsis,
          type,
          countryOfOrigin,
          author,
          artist,
          status,
          publicationYear,
          coverUrl,
          coverSourceUrl,
          sourceUrl,
          officialUrl,
          attribution,
          bannerUrl,
          rating,
          isFeatured,
          isRecommended,
          isPublished,
          importStatus,
          manualOverrideFields,
          updatedAt: new Date(),
        })
        .where(eq(mangas.id, id))
        .returning();

      if (hasGenreIds) {
        await tx.delete(mangaGenres).where(eq(mangaGenres.mangaId, id));
        if (genreIds.length > 0) {
          await tx
            .insert(mangaGenres)
            .values(genreIds.map((genreId) => ({ mangaId: id, genreId })))
            .onConflictDoNothing();
        }
      }
      return row;
    });

    await logAdminActivity(req, 'UPDATE', 'MANGA', updated.title);
    const oldUrlsToCheck: Array<string | null> = [];
    if (existing.coverUrl && existing.coverUrl !== updated.coverUrl) {
      oldUrlsToCheck.push(existing.coverUrl);
    }
    if (existing.bannerUrl && existing.bannerUrl !== updated.bannerUrl) {
      oldUrlsToCheck.push(existing.bannerUrl);
    }
    await cleanupUnusedManagedImages(oldUrlsToCheck);

    const [hydrated] = await hydrateMangas([updated]);
    res.json({ manga: hydrated });
  } catch (error) {
    if (getPgErrorCode(error) === '23503') {
      res.status(400).json({ error: 'Relasi genre tidak valid.' });
      return;
    }
    console.error('Admin update manga failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui komik.' });
  }
});

// B2. ADMIN CONTENT REVIEW, SYNC, TAKEDOWN & EXTERNAL IMPORT (ALL PROTECTED BY requireAdmin)
router.patch('/mangas/:id/review', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const importStatus = req.body?.importStatus;
    if (importStatus !== undefined && !isValidImportStatus(importStatus)) {
      res.status(400).json({ error: 'Status review impor tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const nextStatus = importStatus ?? existing.importStatus;
    const nextPublished =
      req.body?.isPublished !== undefined
        ? Boolean(req.body.isPublished) && nextStatus === 'APPROVED'
        : nextStatus === 'APPROVED';

    const [updated] = await db
      .update(mangas)
      .set({
        importStatus: nextStatus,
        isPublished: nextPublished,
        isFeatured: nextPublished ? existing.isFeatured : false,
        updatedAt: new Date(),
      })
      .where(eq(mangas.id, id))
      .returning();

    await logAdminActivity(
      req,
      `REVIEW_${nextStatus}`,
      'MANGA',
      `${updated.title} (published=${nextPublished})`,
    );

    const [hydrated] = await hydrateMangas([updated]);
    res.json({ manga: hydrated });
  } catch (error) {
    console.error('Admin review manga failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui status review komik.' });
  }
});

router.post('/mangas/:id/takedown', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : 'Permintaan penghapusan konten hak cipta / takedown.';

    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const [updated] = await db
      .update(mangas)
      .set({
        importStatus: 'TAKEDOWN',
        isPublished: false,
        isFeatured: false,
        coverUrl: null,
        attribution: `[TAKEDOWN ${new Date().toISOString().slice(0, 10)}] ${reason}`,
        updatedAt: new Date(),
      })
      .where(eq(mangas.id, id))
      .returning();

    await logAdminActivity(req, 'TAKEDOWN', 'MANGA', `${updated.title} — ${reason}`);
    const [hydrated] = await hydrateMangas([updated]);
    res.json({ manga: hydrated });
  } catch (error) {
    console.error('Admin takedown manga failed:', error);
    res.status(500).json({ error: 'Gagal memproses permintaan penghapusan konten.' });
  }
});

router.post('/mangas/:id/sync', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    if (existing.sourceProvider === 'mangadex' && existing.externalId && isValidMangaDexId(existing.externalId)) {
      const statsMap = await fetchMangaDexStats([existing.externalId]);
      const report = await upsertMangaDexComic({
        mangadexId: existing.externalId,
        preferredEnglishTitle: existing.title,
        statsMap,
        actorId: req.authUser?.id,
        actorName: req.authUser?.name ?? 'Admin',
      });
      const [refreshed] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
      const [hydrated] = refreshed ? await hydrateMangas([refreshed]) : [];
      res.json({ report, manga: hydrated });
      return;
    }

    if (existing.sourceProvider === 'smithsonian_cc0') {
      const report = await upsertSmithsonianHokusaiCC0({
        actorId: req.authUser?.id,
        actorName: req.authUser?.name ?? 'Admin',
      });
      const [refreshed] = await db.select().from(mangas).where(eq(mangas.id, id)).limit(1);
      const [hydrated] = refreshed ? await hydrateMangas([refreshed]) : [];
      res.json({ report, manga: hydrated });
      return;
    }

    res.status(400).json({
      error: 'Komik ini tidak memiliki sumber eksternal yang mendukung sinkronisasi otomatis.',
    });
  } catch (error) {
    console.error('Admin sync manga failed:', error);
    res.status(500).json({ error: 'Gagal menyinkronkan metadata komik.' });
  }
});

router.get('/import/search-mangadex', async (req, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    if (q.length < 2) {
      res.status(400).json({ error: 'Kata kunci pencarian minimal 2 karakter.' });
      return;
    }
    const results = await searchMangaDex(q, 8);
    res.json({ items: results });
  } catch (error) {
    console.error('Admin MangaDex search failed:', error);
    res.status(502).json({ error: 'Gagal mencari judul di MangaDex API.' });
  }
});

router.post('/import/mangadex', async (req: AuthRequest, res) => {
  try {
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
    const report = await upsertMangaDexComic({
      mangadexId,
      preferredEnglishTitle,
      publishImmediately,
      statsMap,
      actorId: req.authUser?.id,
      actorName: req.authUser?.name ?? 'Admin',
    });

    if (report.status === 'NOT_FOUND' || report.status === 'ERROR') {
      res.status(400).json({ error: report.message || 'Impor gagal.', report });
      return;
    }

    res.status(201).json({ report });
  } catch (error) {
    console.error('Admin single MangaDex import failed:', error);
    res.status(500).json({ error: 'Gagal mengimpor komik dari MangaDex.' });
  }
});

router.post('/import/catalog', async (req: AuthRequest, res) => {
  try {
    const includePublicDomainShowcase = req.body?.includePublicDomainShowcase !== false;
    const hideDemoAfterSuccess = req.body?.hideDemoAfterSuccess !== false;

    const summary = await importCuratedRealCatalog({
      includePublicDomainShowcase,
      hideDemoAfterSuccess,
      actorId: req.authUser?.id,
      actorName: req.authUser?.name ?? 'Admin',
    });

    await logAdminActivity(
      req,
      'IMPORT_BATCH',
      'CATALOG',
      `${summary.succeededCount}/18 judul MangaDex diverifikasi`,
    );

    res.json({ summary });
  } catch (error) {
    console.error('Admin batch catalog import failed:', error);
    res.status(500).json({ error: 'Gagal menjalankan sinkronisasi katalog eksternal.' });
  }
});

router.patch('/demo/visibility', async (req: AuthRequest, res) => {
  try {
    const visible = Boolean(req.body?.visible);
    const updated = await db
      .update(mangas)
      .set({
        isPublished: visible,
        updatedAt: new Date(),
      })
      .where(eq(mangas.isDemo, true))
      .returning({ id: mangas.id });

    await logAdminActivity(
      req,
      visible ? 'RESTORE_DEMO' : 'HIDE_DEMO',
      'CATALOG',
      `${updated.length} komik demo ${visible ? 'ditampilkan kembali (rollback)' : 'disembunyikan dari katalog publik'}`,
    );

    res.json({ visible, affectedCount: updated.length });
  } catch (error) {
    console.error('Admin toggle demo visibility failed:', error);
    res.status(500).json({ error: 'Gagal mengubah visibilitas komik demo.' });
  }
});

router.delete('/mangas/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const cascadedPageUrls = await db
      .select({ imageUrl: chapterPages.imageUrl })
      .from(chapterPages)
      .innerJoin(chapters, eq(chapterPages.chapterId, chapters.id))
      .where(eq(chapters.mangaId, id));

    const [deleted] = await db.delete(mangas).where(eq(mangas.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    await cleanupUnusedManagedImages([
      deleted.coverUrl,
      deleted.bannerUrl,
      ...cascadedPageUrls.map((p) => p.imageUrl),
    ]);

    await logAdminActivity(req, 'DELETE', 'MANGA', deleted.title);
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Admin delete manga failed:', error);
    res.status(500).json({ error: 'Gagal menghapus komik.' });
  }
});

// C. MANAGEMENT GENRE
router.get('/genres', async (_req, res) => {
  try {
    const [allGenres, counts] = await Promise.all([
      db.select().from(genres).orderBy(asc(genres.name)),
      db
        .select({ genreId: mangaGenres.genreId, total: count() })
        .from(mangaGenres)
        .groupBy(mangaGenres.genreId),
    ]);
    const countMap = new Map(counts.map((c) => [c.genreId, c.total]));
    res.json({
      items: allGenres.map((g) => ({ ...g, mangaCount: countMap.get(g.id) ?? 0 })),
    });
  } catch (error) {
    console.error('Admin fetch genres failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar genre.' });
  }
});

router.post('/genres', async (req: AuthRequest, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;

    if (name.length < 2 || name.length > 50) {
      res.status(400).json({ error: 'Nama genre harus antara 2 hingga 50 karakter.' });
      return;
    }

    const slug = slugify(name);
    const [dup] = await db
      .select({ id: genres.id })
      .from(genres)
      .where(or(eq(genres.slug, slug), ilike(genres.name, name)))
      .limit(1);

    if (dup) {
      res.status(409).json({ error: 'Genre dengan nama tersebut sudah ada.' });
      return;
    }

    const [created] = await db
      .insert(genres)
      .values({ name, slug, description })
      .returning();

    await logAdminActivity(req, 'CREATE', 'GENRE', created.name);
    res.status(201).json({ genre: { ...created, mangaCount: 0 } });
  } catch (error) {
    console.error('Admin create genre failed:', error);
    res.status(500).json({ error: 'Gagal menambahkan genre.' });
  }
});

router.put('/genres/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID genre tidak valid.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;

    if (name.length < 2 || name.length > 50) {
      res.status(400).json({ error: 'Nama genre harus antara 2 hingga 50 karakter.' });
      return;
    }

    const slug = slugify(name);
    const [updated] = await db
      .update(genres)
      .set({ name, slug, description, updatedAt: new Date() })
      .where(eq(genres.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Genre tidak ditemukan.' });
      return;
    }

    await logAdminActivity(req, 'UPDATE', 'GENRE', updated.name);
    res.json({ genre: updated });
  } catch (error) {
    if (getPgErrorCode(error) === '23505') {
      res.status(409).json({ error: 'Genre dengan nama tersebut sudah ada.' });
      return;
    }
    console.error('Admin update genre failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui genre.' });
  }
});

router.delete('/genres/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID genre tidak valid.' });
      return;
    }

    const [deleted] = await db.delete(genres).where(eq(genres.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Genre tidak ditemukan.' });
      return;
    }

    await logAdminActivity(req, 'DELETE', 'GENRE', deleted.name);
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Admin delete genre failed:', error);
    res.status(500).json({ error: 'Gagal menghapus genre.' });
  }
});

// D. MANAGEMENT CHAPTER
router.get('/mangas/:mangaId/chapters', async (req, res) => {
  try {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    if (!Number.isInteger(mangaId) || mangaId <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [chapterRows, pageCounts] = await Promise.all([
      db
        .select()
        .from(chapters)
        .where(eq(chapters.mangaId, mangaId))
        .orderBy(desc(chapters.chapterNumber)),
      db
        .select({ chapterId: chapterPages.chapterId, total: count() })
        .from(chapterPages)
        .innerJoin(chapters, eq(chapterPages.chapterId, chapters.id))
        .where(eq(chapters.mangaId, mangaId))
        .groupBy(chapterPages.chapterId),
    ]);

    const countMap = new Map(pageCounts.map((c) => [c.chapterId, c.total]));
    res.json({
      items: chapterRows.map((ch) => ({
        ...ch,
        pageCount: countMap.get(ch.id) ?? 0,
      })),
    });
  } catch (error) {
    console.error('Admin fetch chapters failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar chapter.' });
  }
});

router.post('/mangas/:mangaId/chapters', async (req: AuthRequest, res) => {
  try {
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    if (!Number.isInteger(mangaId) || mangaId <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [manga] = await db.select().from(mangas).where(eq(mangas.id, mangaId)).limit(1);
    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const chapterNumber = Number(req.body?.chapterNumber);
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const publishedAt = req.body?.publishedAt ? new Date(req.body.publishedAt) : new Date();

    if (!Number.isFinite(chapterNumber) || chapterNumber < 0) {
      res.status(400).json({ error: 'Nomor chapter harus berupa angka valid (>= 0).' });
      return;
    }
    if (title.length < 2) {
      res.status(400).json({ error: 'Judul chapter minimal 2 karakter.' });
      return;
    }
    if (Number.isNaN(publishedAt.getTime())) {
      res.status(400).json({ error: 'Tanggal publikasi tidak valid.' });
      return;
    }

    const [created] = await db
      .insert(chapters)
      .values({
        mangaId,
        chapterNumber,
        title,
        publishedAt,
      })
      .returning();

    await db.update(mangas).set({ updatedAt: new Date() }).where(eq(mangas.id, mangaId));
    await logAdminActivity(
      req,
      'CREATE',
      'CHAPTER',
      `${manga.title} — Chapter ${chapterNumber}: ${title}`,
    );

    res.status(201).json({ chapter: { ...created, pageCount: 0 } });
  } catch (error: unknown) {
    const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Nomor chapter tersebut sudah ada pada komik ini.' });
      return;
    }
    console.error('Admin create chapter failed:', error);
    res.status(500).json({ error: 'Gagal menambahkan chapter baru.' });
  }
});

router.put('/chapters/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(chapters).where(eq(chapters.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }

    const chapterNumber =
      req.body?.chapterNumber !== undefined ? Number(req.body.chapterNumber) : existing.chapterNumber;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
    const publishedAt = req.body?.publishedAt ? new Date(req.body.publishedAt) : existing.publishedAt;

    if (!Number.isFinite(chapterNumber) || chapterNumber < 0 || title.length < 2) {
      res.status(400).json({ error: 'Nomor chapter dan judul wajib valid.' });
      return;
    }
    if (Number.isNaN(publishedAt.getTime())) {
      res.status(400).json({ error: 'Tanggal publikasi tidak valid.' });
      return;
    }

    const [updated] = await db
      .update(chapters)
      .set({
        chapterNumber,
        title,
        publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(chapters.id, id))
      .returning();

    await logAdminActivity(req, 'UPDATE', 'CHAPTER', `Chapter ${chapterNumber}: ${title}`);
    res.json({ chapter: updated });
  } catch (error) {
    if (getPgErrorCode(error) === '23505') {
      res.status(409).json({ error: 'Nomor chapter tersebut sudah ada pada komik ini.' });
      return;
    }
    console.error('Admin update chapter failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui chapter.' });
  }
});

router.delete('/chapters/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }

    const pageRows = await db
      .select({ imageUrl: chapterPages.imageUrl })
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, id));

    const [deleted] = await db.delete(chapters).where(eq(chapters.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }

    await cleanupUnusedManagedImages(pageRows.map((p) => p.imageUrl));
    await logAdminActivity(req, 'DELETE', 'CHAPTER', `Chapter ${deleted.chapterNumber}: ${deleted.title}`);
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Admin delete chapter failed:', error);
    res.status(500).json({ error: 'Gagal menghapus chapter.' });
  }
});

// E. MANAGEMENT CHAPTER PAGES
router.get('/chapters/:chapterId/pages', async (req, res) => {
  try {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    if (!Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }

    const items = await db
      .select()
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, chapterId))
      .orderBy(asc(chapterPages.pageNumber));

    res.json({ items });
  } catch (error) {
    console.error('Admin fetch pages failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar halaman chapter.' });
  }
});

router.post('/chapters/:chapterId/pages/upload', upload.array('images', 30), async (req: AuthRequest, res) => {
  const uploadedUrls: string[] = [];
  try {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    if (!Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }

    const [chapter] = await db.select().from(chapters).where(eq(chapters.id, chapterId)).limit(1);
    if (!chapter) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }

    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu file gambar untuk diunggah.' });
      return;
    }

    // Validate ALL files (MIME, extension, size, magic bytes) BEFORE writing any object to storage
    const validated = files.map((file) => ({
      file,
      detected: validateImageBuffer(file),
    }));

    for (const item of validated) {
      const url = await storeValidatedImage(item.file, item.detected);
      uploadedUrls.push(url);
    }

    const existingPages = await db
      .select({ pageNumber: chapterPages.pageNumber })
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, chapterId))
      .orderBy(desc(chapterPages.pageNumber));

    let nextPageNum = (existingPages[0]?.pageNumber ?? 0) + 1;

    const inserted = await db
      .insert(chapterPages)
      .values(
        uploadedUrls.map((url) => ({
          chapterId,
          pageNumber: nextPageNum++,
          imageUrl: url,
          caption: `Halaman ${nextPageNum - 1}`,
        })),
      )
      .returning();

    await logAdminActivity(
      req,
      'UPLOAD',
      'PAGES',
      `${inserted.length} halaman pada Chapter ${chapter.chapterNumber}`,
    );

    res.status(201).json({ pages: inserted });
  } catch (error) {
    // Roll back any uploaded objects if an error occurred before DB commit
    await Promise.all(uploadedUrls.map((url) => imageStorage.deleteByUrl(url).catch(() => undefined)));
    console.error('Admin upload pages failed:', error);
    const message = error instanceof Error ? error.message : 'Gagal mengunggah halaman gambar.';
    res.status(400).json({ error: message });
  }
});

router.post('/chapters/:chapterId/pages', async (req: AuthRequest, res) => {
  try {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim() || null : null;

    if (!Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }
    if (!isSafeImageUrl(imageUrl)) {
      res.status(400).json({ error: 'URL gambar halaman tidak valid.' });
      return;
    }

    const [chapter] = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(eq(chapters.id, chapterId))
      .limit(1);

    if (!chapter) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }

    const existingPages = await db
      .select({ pageNumber: chapterPages.pageNumber })
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, chapterId))
      .orderBy(desc(chapterPages.pageNumber));

    const nextPageNum = (existingPages[0]?.pageNumber ?? 0) + 1;

    const [created] = await db
      .insert(chapterPages)
      .values({
        chapterId,
        pageNumber: nextPageNum,
        imageUrl,
        caption,
      })
      .returning();

    await logAdminActivity(req, 'CREATE', 'PAGE', `Halaman ${nextPageNum} (Chapter #${chapterId})`);
    res.status(201).json({ page: created });
  } catch (error) {
    console.error('Admin add page failed:', error);
    res.status(500).json({ error: 'Gagal menambahkan halaman gambar.' });
  }
});

router.put('/chapters/:chapterId/pages/reorder', async (req: AuthRequest, res) => {
  try {
    const chapterId = Number.parseInt(String(req.params['chapterId'] ?? ''), 10);

    if (!Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'ID chapter tidak valid.' });
      return;
    }

    const [chapter] = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(eq(chapters.id, chapterId))
      .limit(1);

    if (!chapter) {
      res.status(404).json({ error: 'Chapter tidak ditemukan.' });
      return;
    }

    const currentPages = await db
      .select({ id: chapterPages.id, pageNumber: chapterPages.pageNumber })
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, chapterId));

    const validation = validateStrictPageReorder(currentPages, req.body?.pageIds);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const normalized = validation.normalized;

    await db.transaction(async (tx) => {
      // Phase 1: move to negative temporary numbers to avoid unique index collision
      for (const item of normalized) {
        await tx
          .update(chapterPages)
          .set({ pageNumber: -item.pageNumber })
          .where(eq(chapterPages.id, item.id));
      }
      // Phase 2: assign final positive sequential numbers
      for (const item of normalized) {
        await tx
          .update(chapterPages)
          .set({ pageNumber: item.pageNumber, updatedAt: new Date() })
          .where(eq(chapterPages.id, item.id));
      }
    });

    const updatedPages = await db
      .select()
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, chapterId))
      .orderBy(asc(chapterPages.pageNumber));

    await logAdminActivity(req, 'REORDER', 'PAGES', `Urutan halaman Chapter #${chapterId}`);
    res.json({ items: updatedPages });
  } catch (error) {
    console.error('Admin reorder pages failed:', error);
    res.status(500).json({ error: 'Gagal menyimpan urutan halaman.' });
  }
});

router.put('/pages/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID halaman tidak valid.' });
      return;
    }

    const [existing] = await db.select().from(chapterPages).where(eq(chapterPages.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Halaman tidak ditemukan.' });
      return;
    }

    const imageUrl =
      typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : existing.imageUrl;
    const caption =
      req.body?.caption !== undefined
        ? typeof req.body.caption === 'string'
          ? req.body.caption.trim() || null
          : null
        : existing.caption;

    if (!isSafeImageUrl(imageUrl)) {
      res.status(400).json({ error: 'URL gambar halaman tidak valid.' });
      return;
    }

    const [updated] = await db
      .update(chapterPages)
      .set({ imageUrl, caption, updatedAt: new Date() })
      .where(eq(chapterPages.id, id))
      .returning();

    await logAdminActivity(req, 'UPDATE', 'PAGE', `Halaman #${updated.pageNumber}`);
    if (existing.imageUrl !== updated.imageUrl) {
      await cleanupUnusedManagedImages([existing.imageUrl]);
    }
    res.json({ page: updated });
  } catch (error) {
    console.error('Admin update page failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui halaman gambar.' });
  }
});

router.delete('/pages/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID halaman tidak valid.' });
      return;
    }

    const [deleted] = await db.delete(chapterPages).where(eq(chapterPages.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Halaman tidak ditemukan.' });
      return;
    }

    // Re-sequence remaining pages cleanly
    const remaining = await db
      .select({ id: chapterPages.id, pageNumber: chapterPages.pageNumber })
      .from(chapterPages)
      .where(eq(chapterPages.chapterId, deleted.chapterId))
      .orderBy(asc(chapterPages.pageNumber));

    await db.transaction(async (tx) => {
      for (let idx = 0; idx < remaining.length; idx++) {
        await tx
          .update(chapterPages)
          .set({ pageNumber: -(idx + 1) })
          .where(eq(chapterPages.id, remaining[idx].id));
      }
      for (let idx = 0; idx < remaining.length; idx++) {
        await tx
          .update(chapterPages)
          .set({ pageNumber: idx + 1, updatedAt: new Date() })
          .where(eq(chapterPages.id, remaining[idx].id));
      }
    });

    await cleanupUnusedManagedImages([deleted.imageUrl]);
    await logAdminActivity(req, 'DELETE', 'PAGE', `Halaman ${deleted.pageNumber}`);
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Admin delete page failed:', error);
    res.status(500).json({ error: 'Gagal menghapus halaman.' });
  }
});

// F. MANAGEMENT USERS (Password hashes NEVER returned)
router.get('/users', async (req, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const whereClause = q
      ? or(ilike(users.name, `%${q}%`), ilike(users.email, `%${q}%`))
      : undefined;

    const [userRows, bookmarkCounts] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt)),
      db
        .select({ userId: bookmarks.userId, total: count() })
        .from(bookmarks)
        .groupBy(bookmarks.userId),
    ]);

    const bmMap = new Map(bookmarkCounts.map((b) => [b.userId, b.total]));

    res.json({
      items: userRows.map((u) => ({
        ...u,
        bookmarkCount: bmMap.get(u.id) ?? 0,
      })),
    });
  } catch (error) {
    console.error('Admin fetch users failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
  }
});

router.patch('/users/:id/status', async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const isActive = Boolean(req.body?.isActive);

    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }

    if (id === req.authUser?.id && !isActive) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun administrator Anda sendiri.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    if (!updated) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    await logAdminActivity(
      req,
      isActive ? 'ACTIVATE' : 'DEACTIVATE',
      'USER',
      `${updated.name} (${updated.email})`,
    );
    res.json({ user: updated });
  } catch (error) {
    console.error('Admin update user status failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui status pengguna.' });
  }
});

router.post('/covers/backfill', async (req: AuthRequest, res) => {
  try {
    const forceAll = req.body?.forceAll === true;
    const summary = await backfillMissingCovers({ forceAll });
    await logAdminActivity(
      req,
      'BACKFILL_COVERS',
      'CATALOG',
      `Backfill cover MangaDex: ${summary.updated}/${summary.checked} diperbarui, ${summary.failed} gagal`,
    );
    res.json({ summary });
  } catch (error) {
    console.error('Admin cover backfill failed:', error);
    res.status(500).json({ error: 'Gagal menjalankan backfill cover.' });
  }
});

export default router;
