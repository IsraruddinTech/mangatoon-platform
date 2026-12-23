import { Router } from 'express';
import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  bookmarks,
  chapters,
  contentImportLogs,
  genres,
  mangaGenres,
  mangaRatings,
  mangaReviews,
  mangas,
  notifications,
  readingHistory,
  readingProgress,
  reviewLikes,
  userGenrePreferences,
  users,
} from '../../db/schema.ts';
import {
  createRateLimiter,
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from '../../middleware/auth.ts';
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
} from '../../utils/platform.ts';
import { isSafeImageUrl } from '../../utils/validation.ts';
import { hydrateMangas } from './comics.ts';

const router = Router();

const reviewLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Terlalu banyak aktivitas review dalam waktu singkat. Coba lagi nanti.',
});

const PUBLIC_MANGA_FILTER = and(
  eq(mangas.isPublished, true),
  eq(mangas.importStatus, 'APPROVED'),
);

// === PROFILE & READING STATS ===
router.get('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [[userRow], [bmCount], [chCount], [comicCount], prefRows, historyRows] =
      await Promise.all([
        db
          .select({
            id: users.id,
            uid: users.uid,
            name: users.name,
            email: users.email,
            role: users.role,
            avatarUrl: users.avatarUrl,
            isActive: users.isActive,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1),
        db.select({ value: count() }).from(bookmarks).where(eq(bookmarks.userId, userId)),
        db.select({ value: count() }).from(readingHistory).where(eq(readingHistory.userId, userId)),
        db
          .select({ value: sql<number>`count(distinct ${readingHistory.mangaId})::int` })
          .from(readingHistory)
          .where(eq(readingHistory.userId, userId)),
        db
          .select({ id: genres.id, name: genres.name, slug: genres.slug })
          .from(userGenrePreferences)
          .innerJoin(genres, eq(userGenrePreferences.genreId, genres.id))
          .where(eq(userGenrePreferences.userId, userId))
          .orderBy(asc(genres.name)),
        db
          .select({ mangaId: readingHistory.mangaId })
          .from(readingHistory)
          .where(eq(readingHistory.userId, userId)),
      ]);

    const readMangaIds = Array.from(new Set(historyRows.map((h) => h.mangaId)));
    const topGenresMap = new Map<number, { id: number; name: string; slug: string; count: number }>();
    if (readMangaIds.length > 0) {
      const links = await db
        .select({
          genreId: genres.id,
          name: genres.name,
          slug: genres.slug,
        })
        .from(mangaGenres)
        .innerJoin(genres, eq(mangaGenres.genreId, genres.id))
        .where(inArray(mangaGenres.mangaId, readMangaIds));
      for (const l of links) {
        const cur = topGenresMap.get(l.genreId) ?? {
          id: l.genreId,
          name: l.name,
          slug: l.slug,
          count: 0,
        };
        cur.count += 1;
        topGenresMap.set(l.genreId, cur);
      }
    }

    const topGenres = Array.from(topGenresMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    res.json({
      user: userRow ?? req.authUser,
      favoriteGenres: prefRows,
      stats: {
        totalBookmarks: bmCount?.value ?? 0,
        totalChaptersRead: chCount?.value ?? 0,
        totalComicsRead: comicCount?.value ?? 0,
        topGenres,
        recentActivityCount: historyRows.length,
      },
    });
  } catch (error) {
    console.error('Failed to load profile:', error);
    res.status(500).json({ error: 'Gagal memuat profil pengguna.' });
  }
});

router.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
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

    // Never allow users to modify their own role or isActive status
    const [updated] = await db
      .update(users)
      .set({
        name,
        ...(avatarRaw !== undefined ? { avatarUrl: avatarRaw || null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        role: users.role,
        avatarUrl: users.avatarUrl,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    res.json({ user: updated });
  } catch (error) {
    console.error('Failed to update profile:', error);
    res.status(500).json({ error: 'Gagal memperbarui profil.' });
  }
});

// === FAVORITE GENRES ===
router.get('/profile/genres', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({ id: genres.id, name: genres.name, slug: genres.slug })
      .from(userGenrePreferences)
      .innerJoin(genres, eq(userGenrePreferences.genreId, genres.id))
      .where(eq(userGenrePreferences.userId, req.authUser!.id))
      .orderBy(asc(genres.name));
    res.json({ genres: rows });
  } catch (error) {
    console.error('Failed to load favorite genres:', error);
    res.status(500).json({ error: 'Gagal memuat genre favorit.' });
  }
});

router.put('/profile/genres', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rawIds: unknown[] = Array.isArray(req.body?.genreIds) ? req.body.genreIds : [];
    const genreIds = Array.from(
      new Set(
        rawIds
          .map((id) => Number.parseInt(String(id), 10))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ).slice(0, 20);

    if (genreIds.length > 0) {
      const valid = await db
        .select({ id: genres.id })
        .from(genres)
        .where(inArray(genres.id, genreIds));
      if (valid.length !== genreIds.length) {
        res.status(400).json({ error: 'Terdapat ID genre yang tidak valid.' });
        return;
      }
    }

    await db.transaction(async (tx) => {
      await tx.delete(userGenrePreferences).where(eq(userGenrePreferences.userId, userId));
      if (genreIds.length > 0) {
        await tx
          .insert(userGenrePreferences)
          .values(genreIds.map((genreId) => ({ userId, genreId })))
          .onConflictDoNothing();
      }
    });

    const saved =
      genreIds.length > 0
        ? await db
            .select({ id: genres.id, name: genres.name, slug: genres.slug })
            .from(genres)
            .where(inArray(genres.id, genreIds))
            .orderBy(asc(genres.name))
        : [];

    res.json({ genres: saved });
  } catch (error) {
    console.error('Failed to save favorite genres:', error);
    res.status(500).json({ error: 'Gagal menyimpan genre favorit.' });
  }
});

// === READING PROGRESS & HISTORY ===
router.get('/reading-progress', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rows = await db
      .select({
        progress: readingProgress,
        manga: mangas,
        chapter: {
          id: chapters.id,
          mangaId: chapters.mangaId,
          chapterNumber: chapters.chapterNumber,
          volume: chapters.volume,
          title: chapters.title,
          publishedAt: chapters.publishedAt,
          readMode: chapters.readMode,
        },
      })
      .from(readingProgress)
      .innerJoin(mangas, eq(readingProgress.mangaId, mangas.id))
      .innerJoin(chapters, eq(readingProgress.chapterId, chapters.id))
      .where(and(eq(readingProgress.userId, userId), PUBLIC_MANGA_FILTER))
      .orderBy(desc(readingProgress.lastReadAt))
      .limit(24);

    const hydratedMangas = await hydrateMangas(rows.map((r) => r.manga));
    const mangaMap = new Map(hydratedMangas.map((m) => [m.id, m]));

    res.json({
      items: rows.map((r) => ({
        id: r.progress.id,
        mangaId: r.progress.mangaId,
        chapterId: r.progress.chapterId,
        pageNumber: r.progress.pageNumber,
        scrollPercent: r.progress.scrollPercent,
        lastReadAt: r.progress.lastReadAt,
        manga: mangaMap.get(r.manga.id),
        chapter: r.chapter,
      })),
    });
  } catch (error) {
    console.error('Failed to load reading progress:', error);
    res.status(500).json({ error: 'Gagal memuat progres bacaan.' });
  }
});

router.put('/reading-progress', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const mangaId = Number.parseInt(String(req.body?.mangaId ?? ''), 10);
    const chapterId = Number.parseInt(String(req.body?.chapterId ?? ''), 10);
    const pageNumber = normalizePageNumber(req.body?.pageNumber);
    const scrollPercent = normalizeScrollPercent(req.body?.scrollPercent);

    if (!Number.isInteger(mangaId) || mangaId <= 0 || !Number.isInteger(chapterId) || chapterId <= 0) {
      res.status(400).json({ error: 'ID komik atau chapter tidak valid.' });
      return;
    }

    const [chapter] = await db
      .select({ id: chapters.id, mangaId: chapters.mangaId })
      .from(chapters)
      .where(and(eq(chapters.id, chapterId), eq(chapters.mangaId, mangaId)))
      .limit(1);

    if (!chapter) {
      res.status(404).json({ error: 'Chapter tidak ditemukan untuk komik ini.' });
      return;
    }

    const now = new Date();
    const [saved] = await db.transaction(async (tx) => {
      const [prog] = await tx
        .insert(readingProgress)
        .values({
          userId,
          mangaId,
          chapterId,
          pageNumber,
          scrollPercent,
          lastReadAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [readingProgress.userId, readingProgress.mangaId],
          set: {
            chapterId,
            pageNumber,
            scrollPercent,
            lastReadAt: now,
            updatedAt: now,
          },
        })
        .returning();

      await tx
        .insert(readingHistory)
        .values({
          userId,
          mangaId,
          chapterId,
          pageNumber,
          lastReadAt: now,
        })
        .onConflictDoUpdate({
          target: [readingHistory.userId, readingHistory.chapterId],
          set: {
            pageNumber,
            lastReadAt: now,
          },
        });

      return [prog];
    });

    res.json({ progress: saved });
  } catch (error) {
    console.error('Failed to save reading progress:', error);
    res.status(500).json({ error: 'Gagal menyimpan progres bacaan.' });
  }
});

router.get('/reading-history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rows = await db
      .select({
        history: readingHistory,
        manga: mangas,
        chapter: {
          id: chapters.id,
          mangaId: chapters.mangaId,
          chapterNumber: chapters.chapterNumber,
          volume: chapters.volume,
          title: chapters.title,
          publishedAt: chapters.publishedAt,
          readMode: chapters.readMode,
        },
      })
      .from(readingHistory)
      .innerJoin(mangas, eq(readingHistory.mangaId, mangas.id))
      .innerJoin(chapters, eq(readingHistory.chapterId, chapters.id))
      .where(and(eq(readingHistory.userId, userId), PUBLIC_MANGA_FILTER))
      .orderBy(desc(readingHistory.lastReadAt))
      .limit(50);

    const hydratedMangas = await hydrateMangas(rows.map((r) => r.manga));
    const mangaMap = new Map(hydratedMangas.map((m) => [m.id, m]));

    res.json({
      items: rows.map((r) => ({
        id: r.history.id,
        mangaId: r.history.mangaId,
        chapterId: r.history.chapterId,
        pageNumber: r.history.pageNumber,
        lastReadAt: r.history.lastReadAt,
        manga: mangaMap.get(r.manga.id),
        chapter: r.chapter,
      })),
    });
  } catch (error) {
    console.error('Failed to load reading history:', error);
    res.status(500).json({ error: 'Gagal memuat riwayat bacaan.' });
  }
});

router.delete('/reading-history/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID riwayat tidak valid.' });
      return;
    }

    const [deleted] = await db
      .delete(readingHistory)
      .where(and(eq(readingHistory.id, id), eq(readingHistory.userId, userId)))
      .returning({ id: readingHistory.id });

    if (!deleted) {
      res.status(404).json({ error: 'Riwayat bacaan tidak ditemukan.' });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Failed to delete reading history item:', error);
    res.status(500).json({ error: 'Gagal menghapus riwayat bacaan.' });
  }
});

router.delete('/reading-history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    await db.transaction(async (tx) => {
      await tx.delete(readingHistory).where(eq(readingHistory.userId, userId));
      await tx.delete(readingProgress).where(eq(readingProgress.userId, userId));
    });
    res.json({ cleared: true });
  } catch (error) {
    console.error('Failed to clear reading history:', error);
    res.status(500).json({ error: 'Gagal membersihkan riwayat bacaan.' });
  }
});

// === PERSONALIZED RECOMMENDATIONS ===
router.get('/recommendations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [allMangas, prefRows, bmRows, histRows] = await Promise.all([
      db.select().from(mangas).where(PUBLIC_MANGA_FILTER),
      db
        .select({ genreId: userGenrePreferences.genreId })
        .from(userGenrePreferences)
        .where(eq(userGenrePreferences.userId, userId)),
      db.select({ mangaId: bookmarks.mangaId }).from(bookmarks).where(eq(bookmarks.userId, userId)),
      db
        .select({ mangaId: readingHistory.mangaId })
        .from(readingHistory)
        .where(eq(readingHistory.userId, userId)),
    ]);

    const hydrated = await hydrateMangas(allMangas);
    const interactedIds = Array.from(
      new Set([...bmRows.map((b) => b.mangaId), ...histRows.map((h) => h.mangaId)]),
    );
    const interactedSet = new Set(interactedIds);
    const interactedGenreWeights = new Map<number, number>();
    const interactedAuthors = new Set<string>();

    for (const c of hydrated) {
      if (interactedSet.has(c.id)) {
        if (c.author) interactedAuthors.add(c.author.trim().toLowerCase());
        for (const g of c.genres) {
          interactedGenreWeights.set(g.id, (interactedGenreWeights.get(g.id) ?? 0) + 1);
        }
      }
    }

    const items = rankPersonalizedComics({
      catalog: hydrated,
      preferredGenreIds: prefRows.map((p) => p.genreId),
      interactedMangaIds: interactedIds,
      interactedGenreWeights,
      interactedAuthors,
      limit: 6,
    });

    res.json({ items });
  } catch (error) {
    console.error('Failed to compute recommendations:', error);
    res.status(500).json({ error: 'Gagal memuat rekomendasi personal.' });
  }
});

// === RATINGS & REVIEWS ===
router.get('/mangas/:slug/reviews', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const slug = String(req.params['slug'] ?? '').trim();
    const [manga] = await db
      .select({ id: mangas.id })
      .from(mangas)
      .where(and(eq(mangas.slug, slug), PUBLIC_MANGA_FILTER))
      .limit(1);

    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const [ratingBuckets, userRatingRow, reviewRows] = await Promise.all([
      db
        .select({
          score: mangaRatings.score,
          total: count(),
        })
        .from(mangaRatings)
        .where(eq(mangaRatings.mangaId, manga.id))
        .groupBy(mangaRatings.score),
      req.authUser
        ? db
            .select({ score: mangaRatings.score })
            .from(mangaRatings)
            .where(
              and(eq(mangaRatings.mangaId, manga.id), eq(mangaRatings.userId, req.authUser.id)),
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select({
          review: mangaReviews,
          userName: users.name,
          userAvatarUrl: users.avatarUrl,
        })
        .from(mangaReviews)
        .innerJoin(users, eq(mangaReviews.userId, users.id))
        .where(and(eq(mangaReviews.mangaId, manga.id), eq(mangaReviews.isHidden, false)))
        .orderBy(desc(mangaReviews.createdAt))
        .limit(50),
    ]);

    const reviewIds = reviewRows.map((r) => r.review.id);
    const likedRows =
      req.authUser && reviewIds.length > 0
        ? await db
            .select({ reviewId: reviewLikes.reviewId })
            .from(reviewLikes)
            .where(
              and(
                eq(reviewLikes.userId, req.authUser.id),
                inArray(reviewLikes.reviewId, reviewIds),
              ),
            )
        : [];

    const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let totalRatings = 0;
    let scoreSum = 0;
    for (const bucket of ratingBuckets) {
      const validScore = clampRatingScore(bucket.score);
      if (validScore !== null) {
        const qty = Number(bucket.total) || 0;
        distribution[validScore as 1 | 2 | 3 | 4 | 5] += qty;
        totalRatings += qty;
        scoreSum += validScore * qty;
      }
    }
    const average = totalRatings > 0 ? Math.round((scoreSum / totalRatings) * 10) / 10 : null;
    const userScore = userRatingRow[0]?.score ?? null;
    const likedSet = new Set(likedRows.map((l) => l.reviewId));

    res.json({
      ratingSummary: { average, count: totalRatings, distribution, userScore },
      reviews: reviewRows.map((r) => ({
        id: r.review.id,
        userId: r.review.userId,
        userName: r.userName,
        userAvatarUrl: r.userAvatarUrl,
        mangaId: r.review.mangaId,
        rating: r.review.rating,
        content: r.review.content,
        isHidden: r.review.isHidden,
        likesCount: r.review.likesCount,
        likedByMe: likedSet.has(r.review.id),
        createdAt: r.review.createdAt,
        updatedAt: r.review.updatedAt,
      })),
    });
  } catch (error) {
    console.error('Failed to fetch reviews:', error);
    res.status(500).json({ error: 'Gagal memuat rating dan review.' });
  }
});

router.post('/mangas/:slug/rating', requireAuth, reviewLimiter, async (req: AuthRequest, res) => {
  try {
    const slug = String(req.params['slug'] ?? '').trim();
    const score = clampRatingScore(req.body?.score);
    if (score === null) {
      res.status(400).json({ error: 'Rating harus berupa angka bulat antara 1 hingga 5.' });
      return;
    }

    const [manga] = await db
      .select({ id: mangas.id })
      .from(mangas)
      .where(and(eq(mangas.slug, slug), PUBLIC_MANGA_FILTER))
      .limit(1);

    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const now = new Date();
    await db
      .insert(mangaRatings)
      .values({ userId: req.authUser!.id, mangaId: manga.id, score, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [mangaRatings.userId, mangaRatings.mangaId],
        set: { score, updatedAt: now },
      });

    await db
      .update(mangaReviews)
      .set({ rating: score, updatedAt: now })
      .where(and(eq(mangaReviews.userId, req.authUser!.id), eq(mangaReviews.mangaId, manga.id)));

    const allScores = await db
      .select({ score: mangaRatings.score })
      .from(mangaRatings)
      .where(eq(mangaRatings.mangaId, manga.id));
    const summary = computeRatingSummary(allScores.map((r) => r.score));

    res.json({ ratingSummary: { ...summary, userScore: score } });
  } catch (error) {
    console.error('Failed to submit rating:', error);
    res.status(500).json({ error: 'Gagal menyimpan rating.' });
  }
});

router.post('/mangas/:slug/reviews', requireAuth, reviewLimiter, async (req: AuthRequest, res) => {
  try {
    const slug = String(req.params['slug'] ?? '').trim();
    const contentCheck = validateReviewContent(req.body?.content);
    if (!contentCheck.valid) {
      res.status(400).json({ error: contentCheck.error });
      return;
    }
    const rawRating = req.body?.rating !== undefined && req.body?.rating !== null ? clampRatingScore(req.body.rating) : null;
    if (req.body?.rating !== undefined && req.body?.rating !== null && rawRating === null) {
      res.status(400).json({ error: 'Rating harus berupa angka bulat antara 1 hingga 5.' });
      return;
    }

    const [manga] = await db
      .select({ id: mangas.id })
      .from(mangas)
      .where(and(eq(mangas.slug, slug), PUBLIC_MANGA_FILTER))
      .limit(1);

    if (!manga) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    const now = new Date();
    const [saved] = await db.transaction(async (tx) => {
      if (rawRating !== null) {
        await tx
          .insert(mangaRatings)
          .values({
            userId: req.authUser!.id,
            mangaId: manga.id,
            score: rawRating,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [mangaRatings.userId, mangaRatings.mangaId],
            set: { score: rawRating, updatedAt: now },
          });
      }

      return tx
        .insert(mangaReviews)
        .values({
          userId: req.authUser!.id,
          mangaId: manga.id,
          rating: rawRating,
          content: contentCheck.value,
          isHidden: false,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [mangaReviews.userId, mangaReviews.mangaId],
          set: {
            ...(rawRating !== null ? { rating: rawRating } : {}),
            content: contentCheck.value,
            isHidden: false,
            updatedAt: now,
          },
        })
        .returning();
    });

    res.status(201).json({
      review: {
        ...saved,
        userName: req.authUser!.name,
        likedByMe: false,
      },
    });
  } catch (error) {
    console.error('Failed to submit review:', error);
    res.status(500).json({ error: 'Gagal menyimpan review.' });
  }
});

router.put('/reviews/:id', requireAuth, reviewLimiter, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    const contentCheck = validateReviewContent(req.body?.content);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID review tidak valid.' });
      return;
    }
    if (!contentCheck.valid) {
      res.status(400).json({ error: contentCheck.error });
      return;
    }

    const [updated] = await db
      .update(mangaReviews)
      .set({ content: contentCheck.value, updatedAt: new Date() })
      .where(and(eq(mangaReviews.id, id), eq(mangaReviews.userId, req.authUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Review tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ review: { ...updated, userName: req.authUser!.name } });
  } catch (error) {
    console.error('Failed to update review:', error);
    res.status(500).json({ error: 'Gagal memperbarui review.' });
  }
});

router.delete('/reviews/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID review tidak valid.' });
      return;
    }
    const [deleted] = await db
      .delete(mangaReviews)
      .where(and(eq(mangaReviews.id, id), eq(mangaReviews.userId, req.authUser!.id)))
      .returning({ id: mangaReviews.id });

    if (!deleted) {
      res.status(404).json({ error: 'Review tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Failed to delete review:', error);
    res.status(500).json({ error: 'Gagal menghapus review.' });
  }
});

router.post('/reviews/:id/like', requireAuth, reviewLimiter, async (req: AuthRequest, res) => {
  try {
    const reviewId = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      res.status(400).json({ error: 'ID review tidak valid.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [review] = await tx
        .select({ id: mangaReviews.id, likesCount: mangaReviews.likesCount })
        .from(mangaReviews)
        .where(and(eq(mangaReviews.id, reviewId), eq(mangaReviews.isHidden, false)))
        .limit(1);

      if (!review) return null;

      const [existing] = await tx
        .select({ reviewId: reviewLikes.reviewId })
        .from(reviewLikes)
        .where(and(eq(reviewLikes.reviewId, reviewId), eq(reviewLikes.userId, req.authUser!.id)))
        .limit(1);

      if (existing) {
        await tx
          .delete(reviewLikes)
          .where(and(eq(reviewLikes.reviewId, reviewId), eq(reviewLikes.userId, req.authUser!.id)));
        const [updated] = await tx
          .update(mangaReviews)
          .set({ likesCount: sql`greatest(${mangaReviews.likesCount} - 1, 0)` })
          .where(eq(mangaReviews.id, reviewId))
          .returning({ likesCount: mangaReviews.likesCount });
        return { likedByMe: false, likesCount: updated?.likesCount ?? 0 };
      }

      await tx.insert(reviewLikes).values({ reviewId, userId: req.authUser!.id });
      const [updated] = await tx
        .update(mangaReviews)
        .set({ likesCount: sql`${mangaReviews.likesCount} + 1` })
        .where(eq(mangaReviews.id, reviewId))
        .returning({ likesCount: mangaReviews.likesCount });
      return { likedByMe: true, likesCount: updated?.likesCount ?? 0 };
    });

    if (!result) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }
    res.json(result);
  } catch (error) {
    console.error('Failed to toggle review like:', error);
    res.status(500).json({ error: 'Gagal memperbarui suka pada review.' });
  }
});

// === NOTIFICATIONS ===
router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    const unreadCount = items.filter((n) => !n.isRead).length;
    res.json({ items, unreadCount });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    res.status(500).json({ error: 'Gagal memuat notifikasi.' });
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID notifikasi tidak valid.' });
      return;
    }
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      return;
    }
    res.json({ notification: updated });
  } catch (error) {
    console.error('Failed to mark notification read:', error);
    res.status(500).json({ error: 'Gagal menandai notifikasi.' });
  }
});

router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.authUser!.id));
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to mark all notifications read:', error);
    res.status(500).json({ error: 'Gagal menandai semua notifikasi.' });
  }
});

router.delete('/notifications/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID notifikasi tidak valid.' });
      return;
    }
    const [deleted] = await db
      .delete(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .returning({ id: notifications.id });
    if (!deleted) {
      res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Failed to delete notification:', error);
    res.status(500).json({ error: 'Gagal menghapus notifikasi.' });
  }
});

// === ADMIN ENHANCEMENTS ===
router.get('/admin/quality', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [allMangas, genreLinks, chCounts] = await Promise.all([
      db.select().from(mangas).orderBy(asc(mangas.title)),
      db.select({ mangaId: mangaGenres.mangaId }).from(mangaGenres),
      db
        .select({ mangaId: chapters.mangaId, total: count() })
        .from(chapters)
        .groupBy(chapters.mangaId),
    ]);

    const hasGenre = new Set(genreLinks.map((g) => g.mangaId));
    const chMap = new Map(chCounts.map((c) => [c.mangaId, c.total]));

    const items = allMangas.map((m) => {
      const issues: string[] = [];
      if (!m.coverUrl) issues.push('Tidak memiliki cover');
      if (!hasGenre.has(m.id)) issues.push('Genre belum terhubung');
      if (!m.synopsis || m.synopsis.trim().length < 20) issues.push('Sinopsis belum lengkap');
      if (!m.author) issues.push('Author belum tersedia');
      if (!m.sourceUrl && m.sourceProvider !== 'demo_seed') issues.push('Source URL belum tersedia');
      const chapterCount = chMap.get(m.id) ?? 0;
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
  } catch (error) {
    console.error('Admin quality audit failed:', error);
    res.status(500).json({ error: 'Gagal memuat audit kualitas konten.' });
  }
});

router.get('/admin/reviews', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const rows = await db
      .select({
        review: mangaReviews,
        userName: users.name,
        mangaTitle: mangas.title,
        mangaSlug: mangas.slug,
      })
      .from(mangaReviews)
      .innerJoin(users, eq(mangaReviews.userId, users.id))
      .innerJoin(mangas, eq(mangaReviews.mangaId, mangas.id))
      .orderBy(desc(mangaReviews.createdAt))
      .limit(100);

    res.json({
      items: rows.map((r) => ({
        ...r.review,
        userName: r.userName,
        mangaTitle: r.mangaTitle,
        mangaSlug: r.mangaSlug,
      })),
    });
  } catch (error) {
    console.error('Admin reviews list failed:', error);
    res.status(500).json({ error: 'Gagal memuat daftar review.' });
  }
});

router.patch('/admin/reviews/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID review tidak valid.' });
      return;
    }
    const isHidden = Boolean(req.body?.isHidden);
    const note =
      typeof req.body?.moderationNote === 'string'
        ? sanitizePlainText(req.body.moderationNote, 300) || null
        : null;

    const [updated] = await db
      .update(mangaReviews)
      .set({ isHidden, moderationNote: note, updatedAt: new Date() })
      .where(eq(mangaReviews.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }

    await db.insert(notifications).values({
      userId: updated.userId,
      type: 'REVIEW_MODERATION',
      title: isHidden ? 'Review Anda disembunyikan' : 'Review Anda dipulihkan',
      message: note || (isHidden ? 'Review disembunyikan oleh moderator.' : 'Review Anda kembali tampil di halaman komik.'),
      linkUrl: null,
    });

    await db.insert(activityLogs).values({
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      action: isHidden ? 'HIDE_REVIEW' : 'RESTORE_REVIEW',
      entityType: 'REVIEW',
      entityName: `Review #${id}`,
    });

    res.json({ review: updated });
  } catch (error) {
    console.error('Admin moderate review failed:', error);
    res.status(500).json({ error: 'Gagal memoderasi review.' });
  }
});

router.delete('/admin/reviews/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number.parseInt(String(req.params['id'] ?? ''), 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID review tidak valid.' });
      return;
    }
    const [deleted] = await db
      .delete(mangaReviews)
      .where(eq(mangaReviews.id, id))
      .returning({ id: mangaReviews.id });
    if (!deleted) {
      res.status(404).json({ error: 'Review tidak ditemukan.' });
      return;
    }
    await db.insert(activityLogs).values({
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      action: 'DELETE',
      entityType: 'REVIEW',
      entityName: `Review #${id}`,
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Admin delete review failed:', error);
    res.status(500).json({ error: 'Gagal menghapus review.' });
  }
});

router.post('/admin/notifications', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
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

    const recipients =
      targetUserId && Number.isInteger(targetUserId) && targetUserId > 0
        ? await db.select({ id: users.id }).from(users).where(eq(users.id, targetUserId))
        : await db.select({ id: users.id }).from(users).where(eq(users.isActive, true));

    if (recipients.length === 0) {
      res.status(404).json({ error: 'Tidak ada penerima yang cocok.' });
      return;
    }

    await db.insert(notifications).values(
      recipients.map((r) => ({
        userId: r.id,
        type,
        title,
        message,
        linkUrl,
      })),
    );

    await db.insert(activityLogs).values({
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      action: 'NOTIFY',
      entityType: 'NOTIFICATION',
      entityName: `${title} (${recipients.length} pengguna)`,
    });

    res.status(201).json({ sentCount: recipients.length });
  } catch (error) {
    console.error('Admin send notification failed:', error);
    res.status(500).json({ error: 'Gagal mengirim notifikasi.' });
  }
});

router.post('/admin/genres/merge', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const sourceId = Number.parseInt(String(req.body?.sourceGenreId ?? ''), 10);
    const targetId = Number.parseInt(String(req.body?.targetGenreId ?? ''), 10);
    if (
      !Number.isInteger(sourceId) ||
      sourceId <= 0 ||
      !Number.isInteger(targetId) ||
      targetId <= 0 ||
      sourceId === targetId
    ) {
      res.status(400).json({ error: 'Pilih dua genre berbeda yang valid untuk digabungkan.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [source] = await tx.select().from(genres).where(eq(genres.id, sourceId)).limit(1);
      const [target] = await tx.select().from(genres).where(eq(genres.id, targetId)).limit(1);
      if (!source || !target) return null;

      const sourceLinks = await tx
        .select({ mangaId: mangaGenres.mangaId })
        .from(mangaGenres)
        .where(eq(mangaGenres.genreId, sourceId));

      if (sourceLinks.length > 0) {
        await tx
          .insert(mangaGenres)
          .values(sourceLinks.map((l) => ({ mangaId: l.mangaId, genreId: targetId })))
          .onConflictDoNothing();
      }
      await tx.delete(mangaGenres).where(eq(mangaGenres.genreId, sourceId));

      const prefLinks = await tx
        .select({ userId: userGenrePreferences.userId })
        .from(userGenrePreferences)
        .where(eq(userGenrePreferences.genreId, sourceId));
      if (prefLinks.length > 0) {
        await tx
          .insert(userGenrePreferences)
          .values(prefLinks.map((p) => ({ userId: p.userId, genreId: targetId })))
          .onConflictDoNothing();
      }
      await tx.delete(userGenrePreferences).where(eq(userGenrePreferences.genreId, sourceId));
      await tx.delete(genres).where(and(eq(genres.id, sourceId), ne(genres.id, targetId)));

      await tx.insert(activityLogs).values({
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        action: 'MERGE',
        entityType: 'GENRE',
        entityName: `${source.name} → ${target.name} (${sourceLinks.length} komik)`,
      });

      return { sourceName: source.name, targetName: target.name, movedCount: sourceLinks.length };
    });

    if (!result) {
      res.status(404).json({ error: 'Genre asal atau tujuan tidak ditemukan.' });
      return;
    }

    res.json(result);
  } catch (error) {
    console.error('Admin merge genres failed:', error);
    res.status(500).json({ error: 'Gagal menggabungkan genre.' });
  }
});

router.get('/admin/import/logs', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const items = await db
      .select()
      .from(contentImportLogs)
      .orderBy(desc(contentImportLogs.createdAt))
      .limit(50);
    res.json({ items });
  } catch (error) {
    console.error('Admin import logs failed:', error);
    res.status(500).json({ error: 'Gagal memuat log impor.' });
  }
});

export default router;
