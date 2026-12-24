#!/usr/bin/env tsx
/**
 * Strictly READ-ONLY catalog & record audit for Neon PostgreSQL.
 *
 * Usage:
 *   npx tsx scripts/audit-catalog-records.ts
 *
 * Guarantees:
 *   - Uses ONLY SELECT queries (zero INSERT, UPDATE, DELETE, or DDL).
 *   - Never calls ensureSeeded().
 *   - Never modifies or deletes any existing record (including Hokusai CC0).
 *   - Never prints DATABASE_URL, passwords, or password hashes.
 */
import 'dotenv/config';
import { asc, count, desc, eq } from 'drizzle-orm';
import { resolveDatabaseUrl } from '../src/utils/dbGuard.ts';

async function main() {
  const dbUrl = resolveDatabaseUrl(process.env);
  if (!dbUrl) {
    console.error('[FAIL] DATABASE_URL wajib tersedia untuk audit read-only Neon PostgreSQL.');
    process.exit(2);
  }

  const { db, createPool } = await import('../src/db/index.ts');
  const {
    activityLogs,
    bookmarks,
    chapterPages,
    chapters,
    genres,
    mangaGenres,
    mangas,
    userSessions,
    users,
  } = await import('../src/db/schema.ts');
  const pool = createPool();

  try {
    const [
      [{ value: usersCount }],
      [{ value: genresCount }],
      [{ value: mangasCount }],
      [{ value: mangaGenresCount }],
      [{ value: chaptersCount }],
      [{ value: chapterPagesCount }],
      [{ value: bookmarksCount }],
      [{ value: activityLogsCount }],
      [{ value: userSessionsCount }],
      mangaRows,
      genreRows,
      linkRows,
      chapterRows,
      pageCounts,
      recentLogs,
    ] = await Promise.all([
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(genres),
      db.select({ value: count() }).from(mangas),
      db.select({ value: count() }).from(mangaGenres),
      db.select({ value: count() }).from(chapters),
      db.select({ value: count() }).from(chapterPages),
      db.select({ value: count() }).from(bookmarks),
      db.select({ value: count() }).from(activityLogs),
      db.select({ value: count() }).from(userSessions),
      db
        .select({
          id: mangas.id,
          title: mangas.title,
          slug: mangas.slug,
          type: mangas.type,
          sourceProvider: mangas.sourceProvider,
          externalId: mangas.externalId,
          importStatus: mangas.importStatus,
          isPublished: mangas.isPublished,
          isDemo: mangas.isDemo,
          createdAt: mangas.createdAt,
        })
        .from(mangas)
        .orderBy(asc(mangas.id)),
      db
        .select({
          id: genres.id,
          name: genres.name,
          slug: genres.slug,
        })
        .from(genres)
        .orderBy(asc(genres.name)),
      db
        .select({
          mangaId: mangaGenres.mangaId,
          genreId: mangaGenres.genreId,
        })
        .from(mangaGenres),
      db
        .select({
          id: chapters.id,
          mangaId: chapters.mangaId,
          chapterNumber: chapters.chapterNumber,
          title: chapters.title,
          sourceProvider: chapters.sourceProvider,
          readMode: chapters.readMode,
        })
        .from(chapters)
        .orderBy(asc(chapters.mangaId), asc(chapters.chapterNumber)),
      db
        .select({
          chapterId: chapterPages.chapterId,
          pageCount: count(),
        })
        .from(chapterPages)
        .groupBy(chapterPages.chapterId),
      db
        .select({
          id: activityLogs.id,
          actorName: activityLogs.actorName,
          action: activityLogs.action,
          entityType: activityLogs.entityType,
          entityName: activityLogs.entityName,
          createdAt: activityLogs.createdAt,
        })
        .from(activityLogs)
        .orderBy(desc(activityLogs.createdAt))
        .limit(20),
    ]);

    const genreNameById = new Map(genreRows.map((g) => [g.id, g.name]));
    const pagesByChapterId = new Map(pageCounts.map((p) => [p.chapterId, p.pageCount]));

    const comics = mangaRows.map((m) => {
      const mGenres = linkRows
        .filter((l) => l.mangaId === m.id)
        .map((l) => genreNameById.get(l.genreId) ?? `genre#${l.genreId}`);
      const mChapters = chapterRows
        .filter((c) => c.mangaId === m.id)
        .map((c) => ({
          id: c.id,
          chapterNumber: c.chapterNumber,
          title: c.title,
          sourceProvider: c.sourceProvider,
          readMode: c.readMode,
          pageCount: pagesByChapterId.get(c.id) ?? 0,
        }));
      return {
        ...m,
        genres: mGenres,
        chapterCount: mChapters.length,
        totalPages: mChapters.reduce((sum, ch) => sum + ch.pageCount, 0),
        chapters: mChapters,
      };
    });

    const hokusaiRecord = comics.find(
      (c) =>
        c.sourceProvider === 'smithsonian_cc0' ||
        c.slug === 'hokusai-manga-vol-14-cc0',
    );

    const report = {
      mode: 'READ_ONLY_AUDIT',
      writesPerformed: 0,
      counts: {
        users: usersCount,
        genres: genresCount,
        mangas: mangasCount,
        manga_genres: mangaGenresCount,
        chapters: chaptersCount,
        chapter_pages: chapterPagesCount,
        bookmarks: bookmarksCount,
        activity_logs: activityLogsCount,
        user_sessions: userSessionsCount,
      },
      hokusaiCc0Present: Boolean(hokusaiRecord),
      hokusaiSummary: hokusaiRecord
        ? {
            id: hokusaiRecord.id,
            title: hokusaiRecord.title,
            slug: hokusaiRecord.slug,
            genres: hokusaiRecord.genres,
            chapterCount: hokusaiRecord.chapterCount,
            totalPages: hokusaiRecord.totalPages,
            note: 'Record dipertahankan (tidak dihapus oleh audit read-only).',
          }
        : null,
      genres: genreRows,
      comics,
      recentActivityLogs: recentLogs,
    };

    console.log(JSON.stringify(report, null, 2));
    console.log('[PASS] Audit read-only selesai. Tidak ada data yang diubah atau dihapus.');
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main().catch((err) => {
  console.error('[FAIL] Audit read-only gagal:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
