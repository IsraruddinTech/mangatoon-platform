import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activityLogs,
  chapterPages,
  chapters,
  genres,
  mangaGenres,
  mangas,
} from '../db/schema.ts';
import {
  CURATED_TARGET_CATALOG,
  type CuratedTargetComic,
  isValidMangaDexId,
  type MangaDexApiChapter,
  type MangaDexApiManga,
  mapMangaDexPayload,
  mergeWithManualOverrides,
  normalizeMangaDexFeedChapters,
  SMITHSONIAN_CC0_ATTRIBUTION,
} from '../utils/catalogMapper.ts';
import { isSafeExternalUrl, slugify } from '../utils/validation.ts';

const MANGADEX_API_BASE = 'https://api.mangadex.org';
const SMITHSONIAN_IIIF_MANIFEST =
  'https://iiif.archive.org/iiif/denshinkaishuhov14katsa/manifest.json';
const SMITHSONIAN_SOURCE_URL =
  'https://library.si.edu/digital-library/book/denshinkaishuhov14katsa';
const SMITHSONIAN_COVER_URL =
  'https://library.si.edu/sites/default/files/books/covers/denshinkaishuhov14katsa_cover.jpg';
const USER_AGENT = 'MangaToonCatalog/1.0 (+https://mangatoon.local)';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 15000): Promise<T> {
  const parsed = new URL(url);
  if (
    parsed.hostname !== 'api.mangadex.org' &&
    parsed.hostname !== 'iiif.archive.org'
  ) {
    throw new Error(`Host eksternal tidak diizinkan: ${parsed.hostname}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} dari ${parsed.hostname}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMangaDexCoverFileName(coverId: string): Promise<string | null> {
  if (!isValidMangaDexId(coverId)) return null;
  try {
    const url = `${MANGADEX_API_BASE}/cover/${coverId}`;
    const body = await fetchJsonWithTimeout<{
      data?: { id?: string; attributes?: { fileName?: string } };
    }>(url);
    const fileName = body.data?.attributes?.fileName;
    return typeof fileName === 'string' && fileName.trim() ? fileName.trim() : null;
  } catch (err) {
    console.warn(`Failed to fetch MangaDex cover ${coverId}:`, err);
    return null;
  }
}

async function resolveMissingCoverArt(manga: MangaDexApiManga): Promise<MangaDexApiManga> {
  const rels = manga.relationships ?? [];
  const coverRel = rels.find((r) => r.type === 'cover_art');
  if (!coverRel || coverRel.attributes?.fileName || !isValidMangaDexId(coverRel.id)) {
    return manga;
  }
  const fileName = await fetchMangaDexCoverFileName(coverRel.id);
  if (!fileName) return manga;
  return {
    ...manga,
    relationships: rels.map((r) =>
      r.id === coverRel.id && r.type === 'cover_art'
        ? { ...r, attributes: { ...r.attributes, fileName } }
        : r,
    ),
  };
}

export async function fetchMangaDexById(mangaId: string): Promise<MangaDexApiManga | null> {
  if (!isValidMangaDexId(mangaId)) return null;
  const url = `${MANGADEX_API_BASE}/manga/${mangaId}?includes[]=author&includes[]=artist&includes[]=cover_art`;
  const body = await fetchJsonWithTimeout<{ data?: MangaDexApiManga }>(url);
  if (!body.data) return null;
  return resolveMissingCoverArt(body.data);
}

export async function searchMangaDex(query: string, limit = 8) {
  const safeLimit = Math.min(15, Math.max(1, limit));
  const url = `${MANGADEX_API_BASE}/manga?title=${encodeURIComponent(query)}&limit=${safeLimit}&includes[]=author&includes[]=artist&includes[]=cover_art&order[followedCount]=desc&contentRating[]=safe&contentRating[]=suggestive`;
  const body = await fetchJsonWithTimeout<{ data?: MangaDexApiManga[] }>(url);
  const enriched = await Promise.all((body.data ?? []).map((item) => resolveMissingCoverArt(item)));
  return enriched.map((item) => mapMangaDexPayload(item));
}

export async function fetchMangaDexStats(
  mangaIds: string[],
): Promise<Map<string, { rating: number; follows: number }>> {
  const result = new Map<string, { rating: number; follows: number }>();
  const validIds = mangaIds.filter(isValidMangaDexId);
  if (validIds.length === 0) return result;

  const qs = validIds.map((id) => `manga[]=${encodeURIComponent(id)}`).join('&');
  const url = `${MANGADEX_API_BASE}/statistics/manga?${qs}`;
  try {
    const body = await fetchJsonWithTimeout<{
      statistics?: Record<
        string,
        {
          rating?: { bayesian?: number | null; average?: number | null };
          follows?: number | null;
        }
      >;
    }>(url);

    for (const [id, stat] of Object.entries(body.statistics ?? {})) {
      const score10 = stat.rating?.bayesian ?? stat.rating?.average ?? null;
      const rating5 =
        typeof score10 === 'number' && Number.isFinite(score10)
          ? Math.round(Math.min(5, Math.max(1, score10 / 2)) * 10) / 10
          : 4.5;
      const follows =
        typeof stat.follows === 'number' && Number.isFinite(stat.follows) ? stat.follows : 0;
      result.set(id, { rating: rating5, follows });
    }
  } catch (err) {
    console.warn('Failed to fetch MangaDex statistics (using defaults):', err);
  }
  return result;
}

export async function fetchMangaDexFeedChapters(mangaId: string, limit = 40) {
  if (!isValidMangaDexId(mangaId)) return [];
  const url = `${MANGADEX_API_BASE}/manga/${mangaId}/feed?translatedLanguage[]=en&order[chapter]=desc&limit=${limit}&includes[]=scanlation_group&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica`;
  try {
    const body = await fetchJsonWithTimeout<{ data?: MangaDexApiChapter[] }>(url);
    return normalizeMangaDexFeedChapters(body.data ?? [], 15);
  } catch (err) {
    console.warn(`Failed to fetch MangaDex feed for ${mangaId}:`, err);
    return [];
  }
}

async function ensureGenresByNames(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  names: string[],
): Promise<number[]> {
  const genreIds: number[] = [];
  for (const rawName of names) {
    const name = rawName.trim();
    if (name.length < 2) continue;
    const slug = slugify(name);
    const [existing] = await tx.select().from(genres).where(eq(genres.slug, slug)).limit(1);
    if (existing) {
      genreIds.push(existing.id);
    } else {
      const [inserted] = await tx
        .insert(genres)
        .values({
          name,
          slug,
          description: `Koleksi komik dengan kategori ${name}.`,
        })
        .onConflictDoNothing()
        .returning();
      if (inserted) {
        genreIds.push(inserted.id);
      } else {
        const [refetched] = await tx.select().from(genres).where(eq(genres.slug, slug)).limit(1);
        if (refetched) genreIds.push(refetched.id);
      }
    }
  }
  return Array.from(new Set(genreIds));
}

export interface ImportedComicReportItem {
  targetTitle: string;
  status: 'IMPORTED' | 'UPDATED' | 'WOULD_IMPORT' | 'NEEDS_REVIEW' | 'NOT_FOUND' | 'ERROR';
  mangaId?: number;
  externalId?: string;
  sourceProvider: 'mangadex' | 'smithsonian_cc0';
  type?: string;
  hasCover: boolean;
  chaptersImported: number;
  wouldImportChapters?: number;
  readMode: 'reader' | 'external' | 'none';
  message?: string;
}

export async function upsertMangaDexComic(params: {
  mangadexId: string;
  preferredEnglishTitle?: string;
  isFeatured?: boolean;
  isRecommended?: boolean;
  publishImmediately?: boolean;
  statsMap?: Map<string, { rating: number; follows: number }>;
  actorId?: number | null;
  actorName?: string;
  skipChapters?: boolean;
  dryRun?: boolean;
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
    const feedChapters = params.skipChapters
      ? []
      : await fetchMangaDexFeedChapters(mapped.externalId);

    // Strictly return before touching db.transaction / insert / update / delete during dry-run
    if (params.dryRun) {
      return {
        targetTitle: mapped.title,
        status: 'WOULD_IMPORT',
        externalId: mapped.externalId,
        sourceProvider: 'mangadex',
        type: mapped.type,
        hasCover: Boolean(mapped.coverUrl),
        chaptersImported: 0,
        wouldImportChapters: feedChapters.length,
        readMode: feedChapters.length > 0 ? 'external' : 'none',
        message: 'Dry-run: tidak ada operasi INSERT, UPDATE, atau DELETE yang dijalankan.',
      };
    }

    const publishFlag =
      params.publishImmediately !== undefined
        ? params.publishImmediately && mapped.importStatus === 'APPROVED'
        : mapped.importStatus === 'APPROVED';

    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(mangas)
        .where(
          and(
            eq(mangas.sourceProvider, 'mangadex'),
            eq(mangas.externalId, mapped.externalId),
          ),
        )
        .limit(1);

      let mangaRecord = existing;
      let action: 'IMPORTED' | 'UPDATED' = 'IMPORTED';

      if (existing) {
        action = 'UPDATED';
        const safePatch = mergeWithManualOverrides(
          existing,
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
          existing.manualOverrideFields,
        );

        const [updated] = await tx
          .update(mangas)
          .set({
            ...safePatch,
            rating: stat?.rating ?? existing.rating,
            viewsCount: Math.max(existing.viewsCount, stat?.follows ?? 0),
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(mangas.id, existing.id))
          .returning();
        mangaRecord = updated;
      } else {
        // Ensure unique slug
        let slug = mapped.slug;
        const [dupSlug] = await tx
          .select({ id: mangas.id })
          .from(mangas)
          .where(eq(mangas.slug, slug))
          .limit(1);
        if (dupSlug) {
          slug = `${slug}-${mapped.externalId.slice(0, 6)}`;
        }

        const [inserted] = await tx
          .insert(mangas)
          .values({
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
            lastSyncedAt: new Date(),
          })
          .returning();
        mangaRecord = inserted;
      }

      if (!mangaRecord) {
        throw new Error('Gagal menyimpan entri komik ke database.');
      }

      // Sync genre relations cleanly & idempotently inside the transaction
      // (removes invalid/non-canonical tags such as Animals without affecting comics/chapters/bookmarks)
      const genreIds = await ensureGenresByNames(tx, mapped.genreNames);
      if (genreIds.length > 0) {
        await tx.delete(mangaGenres).where(eq(mangaGenres.mangaId, mangaRecord.id));
        for (const genreId of genreIds) {
          await tx
            .insert(mangaGenres)
            .values({ mangaId: mangaRecord.id, genreId })
            .onConflictDoNothing();
        }
      }

      // Upsert verified external chapters WITHOUT overwriting existing reader chapters with pages
      let upsertedChapters = 0;
      for (const ch of feedChapters) {
        const [existingCh] = await tx
          .select()
          .from(chapters)
          .where(
            and(
              eq(chapters.mangaId, mangaRecord.id),
              eq(chapters.chapterNumber, ch.chapterNumber),
            ),
          )
          .limit(1);

        if (existingCh) {
          // Never overwrite chapter that already has valid local/licensed pages
          if (existingCh.readMode === 'external') {
            await tx
              .update(chapters)
              .set({
                volume: ch.volume,
                title: ch.title,
                publishedAt: ch.publishedAt,
                externalId: ch.externalId,
                externalUrl: ch.externalUrl,
                scanlationGroup: ch.scanlationGroup,
                attribution: ch.attribution,
                updatedAt: new Date(),
              })
              .where(eq(chapters.id, existingCh.id));
            upsertedChapters += 1;
          }
        } else {
          await tx.insert(chapters).values({
            mangaId: mangaRecord.id,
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
          });
          upsertedChapters += 1;
        }
      }

      return { mangaRecord, action, upsertedChapters };
    });

    if (params.actorName) {
      await db.insert(activityLogs).values({
        actorId: params.actorId ?? null,
        actorName: params.actorName,
        action: outcome.action === 'IMPORTED' ? 'IMPORT' : 'SYNC',
        entityType: 'MANGA',
        entityName: `${outcome.mangaRecord.title} (mangadex:${mapped.externalId.slice(0, 8)})`,
      });
    }

    return {
      targetTitle: outcome.mangaRecord.title,
      status: mapped.importStatus === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : outcome.action,
      mangaId: outcome.mangaRecord.id,
      externalId: mapped.externalId,
      sourceProvider: 'mangadex',
      type: mapped.type,
      hasCover: Boolean(mapped.coverUrl),
      chaptersImported: outcome.upsertedChapters,
      readMode: outcome.upsertedChapters > 0 ? 'external' : 'none',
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

export async function upsertSmithsonianHokusaiCC0(params?: {
  actorId?: number | null;
  actorName?: string;
  dryRun?: boolean;
}): Promise<ImportedComicReportItem> {
  try {
    const externalId = 'denshinkaishuhov14katsa';
    const title = 'Hokusai Manga (Vol. 14 — CC0 Public Domain)';

    // Strictly return before any DB write during dry-run
    if (params?.dryRun) {
      return {
        targetTitle: title,
        status: 'WOULD_IMPORT',
        externalId,
        sourceProvider: 'smithsonian_cc0',
        type: 'Manga',
        hasCover: true,
        chaptersImported: 0,
        wouldImportChapters: 1,
        readMode: 'reader',
        message: 'Dry-run: Hokusai CC0 tidak ditulis ke database.',
      };
    }

    const manifest = await fetchJsonWithTimeout<{
      items?: Array<{
        items?: Array<{
          items?: Array<{
            body?: {
              id?: string;
              service?: Array<{ id?: string }>;
            };
          }>;
        }>;
      }>;
    }>(SMITHSONIAN_IIIF_MANIFEST);

    // Select 12 verified interior woodblock-print pages (canvases 5..16) at 1000px width for fast vertical reading
    const canvases = (manifest.items ?? []).slice(4, 16);
    const pageUrls: string[] = [];
    for (const canvas of canvases) {
      const body = canvas.items?.[0]?.items?.[0]?.body;
      const serviceId = body?.service?.[0]?.id;
      const url = serviceId
        ? `${serviceId}/full/1000,/0/default.jpg`
        : body?.id || '';
      if (url && isSafeExternalUrl(url)) {
        pageUrls.push(url);
      }
    }

    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(mangas)
        .where(
          and(
            eq(mangas.sourceProvider, 'smithsonian_cc0'),
            eq(mangas.externalId, externalId),
          ),
        )
        .limit(1);

      let mangaRecord = existing;
      let action: 'IMPORTED' | 'UPDATED' = 'IMPORTED';

      const payload = {
        title,
        alternativeTitle: 'Denshin Kaishu Hokusai Manga · 伝神開手北斎漫画',
        synopsis:
          'Koleksi sketsa klasik Jepang karya maestro ukiyo-e Katsushika Hokusai (Volume 14), didigitalisasi oleh Smithsonian Libraries & Archives di bawah lisensi CC0 1.0 Public Domain sehingga seluruh halaman dapat dibaca penuh secara legal melalui Comic Reader vertikal.',
        type: 'Manga' as const,
        countryOfOrigin: 'Japan',
        author: 'Katsushika Hokusai',
        artist: 'Katsushika Hokusai',
        status: 'Completed' as const,
        publicationYear: 1875,
        coverUrl: SMITHSONIAN_COVER_URL,
        coverSourceUrl: SMITHSONIAN_COVER_URL,
        sourceUrl: SMITHSONIAN_SOURCE_URL,
        officialUrl: SMITHSONIAN_SOURCE_URL,
        attribution: SMITHSONIAN_CC0_ATTRIBUTION,
      };

      if (existing) {
        action = 'UPDATED';
        const safePatch = mergeWithManualOverrides(
          existing,
          payload,
          existing.manualOverrideFields,
        );
        const [updated] = await tx
          .update(mangas)
          .set({
            ...safePatch,
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(mangas.id, existing.id))
          .returning();
        mangaRecord = updated;
      } else {
        const [inserted] = await tx
          .insert(mangas)
          .values({
            ...payload,
            slug: 'hokusai-manga-vol-14-cc0',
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
            lastSyncedAt: new Date(),
          })
          .returning();
        mangaRecord = inserted;
      }

      if (!mangaRecord) throw new Error('Gagal menyimpan Hokusai Manga CC0.');

      const genreIds = await ensureGenresByNames(tx, ['Historical', 'Slice of Life', 'Adventure']);
      for (const genreId of genreIds) {
        await tx
          .insert(mangaGenres)
          .values({ mangaId: mangaRecord.id, genreId })
          .onConflictDoNothing();
      }

      // Upsert single CC0 public-domain readable chapter with verified IIIF pages
      const [existingChapter] = await tx
        .select()
        .from(chapters)
        .where(and(eq(chapters.mangaId, mangaRecord.id), eq(chapters.chapterNumber, 1)))
        .limit(1);

      let chapterId = existingChapter?.id;
      if (!existingChapter) {
        const [insertedChapter] = await tx
          .insert(chapters)
          .values({
            mangaId: mangaRecord.id,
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
          })
          .returning();
        chapterId = insertedChapter?.id;
      }

      if (chapterId && pageUrls.length > 0) {
        const existingPages = await tx
          .select({ id: chapterPages.id })
          .from(chapterPages)
          .where(eq(chapterPages.chapterId, chapterId));
        if (existingPages.length === 0) {
          await tx.insert(chapterPages).values(
            pageUrls.map((imageUrl, idx) => ({
              chapterId: chapterId!,
              pageNumber: idx + 1,
              imageUrl,
              caption: `Hokusai Manga Vol. 14 — Lembar ${idx + 1} (Smithsonian Libraries CC0)`,
            })),
          );
        }
      }

      return { mangaRecord, action, pageCount: pageUrls.length };
    });

    if (params?.actorName) {
      await db.insert(activityLogs).values({
        actorId: params.actorId ?? null,
        actorName: params.actorName,
        action: outcome.action === 'IMPORTED' ? 'IMPORT' : 'SYNC',
        entityType: 'MANGA',
        entityName: `${outcome.mangaRecord.title} (smithsonian_cc0)`,
      });
    }

    return {
      targetTitle: outcome.mangaRecord.title,
      status: outcome.action,
      mangaId: outcome.mangaRecord.id,
      externalId,
      sourceProvider: 'smithsonian_cc0',
      type: 'Manga',
      hasCover: true,
      chaptersImported: outcome.pageCount > 0 ? 1 : 0,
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

export async function importCuratedRealCatalog(options?: {
  includePublicDomainShowcase?: boolean;
  hideDemoAfterSuccess?: boolean;
  skipChapters?: boolean;
  dryRun?: boolean;
  actorId?: number | null;
  actorName?: string;
  targets?: readonly CuratedTargetComic[];
}) {
  const isDryRun = Boolean(options?.dryRun);
  const includeCC0 = options?.includePublicDomainShowcase === true;
  const targets = options?.targets ?? CURATED_TARGET_CATALOG;
  const statsMap = isDryRun
    ? new Map<string, { rating: number; follows: number }>()
    : await fetchMangaDexStats(targets.map((t) => t.mangadexId));
  const results: ImportedComicReportItem[] = [];

  for (const target of targets) {
    if (isDryRun) {
      // Offline zero-write dry-run preview (never invokes db.transaction/insert/update/delete)
      results.push({
        targetTitle: target.targetTitle,
        status: 'WOULD_IMPORT',
        externalId: target.mangadexId,
        sourceProvider: 'mangadex',
        type: target.expectedType,
        hasCover: Boolean(target.officialOverrides?.coverUrl),
        chaptersImported: 0,
        readMode: options?.skipChapters ? 'none' : 'external',
        message: 'Dry-run: tidak ada operasi INSERT, UPDATE, atau DELETE yang dijalankan.',
      });
      continue;
    }

    const item = await upsertMangaDexComic({
      mangadexId: target.mangadexId,
      preferredEnglishTitle: target.targetTitle,
      isFeatured: target.isFeatured,
      isRecommended: target.isRecommended,
      publishImmediately: true,
      skipChapters: options?.skipChapters,
      dryRun: false,
      statsMap,
      actorId: options?.actorId,
      actorName: options?.actorName,
    });
    results.push(item);
    await sleep(220);
  }

  let publicDomainItem: ImportedComicReportItem | null = null;
  // Hokusai CC0 is strictly opt-in (NEVER auto-imported by default)
  if (includeCC0) {
    publicDomainItem = await upsertSmithsonianHokusaiCC0({
      actorId: options?.actorId,
      actorName: options?.actorName,
      dryRun: isDryRun,
    });
  }

  const wouldImportCount = results.filter((r) => r.status === 'WOULD_IMPORT').length;
  const succeededCount = isDryRun
    ? 0
    : results.filter((r) => r.status === 'IMPORTED' || r.status === 'UPDATED').length;

  // Phase 9: Tag legacy demo comics & hide them ONLY after a real (non-dry-run) import succeeds
  let hiddenDemoCount = 0;
  if (!isDryRun && options?.hideDemoAfterSuccess === true && succeededCount >= 12) {
    const demoSlugs = [
      'crimson-eclipse',
      'tokyo-clockwork',
      'jade-immortal',
      'starlight-atelier',
      'iron-vanguard',
      'velvet-nocturne',
    ];
    for (const slug of demoSlugs) {
      const updated = await db
        .update(mangas)
        .set({
          isDemo: true,
          isPublished: false,
          isFeatured: false,
          sourceProvider: 'demo_seed',
          externalId: slug,
          attribution: 'Konten demo orisinal MangaToon (disembunyikan, rollback tersedia).',
          updatedAt: new Date(),
        })
        .where(eq(mangas.slug, slug))
        .returning({ id: mangas.id });
      hiddenDemoCount += updated.length;
    }
  }

  return {
    dryRun: isDryRun,
    writesPerformed: isDryRun ? 0 : undefined,
    results,
    publicDomainItem,
    wouldImportCount,
    succeededCount,
    hiddenDemoCount,
  };
}

/**
 * Idempotent cover backfill for PostgreSQL.
 * Inspects MangaDex comics whose cover_url or cover_source_url is missing,
 * resolves the canonical cover_art filename (including GET /cover/{coverId} fallback),
 * and updates ONLY cover metadata fields without touching chapters, genres, bookmarks, or users.
 */
export async function backfillMissingCovers(options?: {
  forceAll?: boolean;
}): Promise<{ checked: number; updated: number; failed: number; details: Array<{ title: string; status: string; coverUrl: string | null }> }> {
  const rows = await db
    .select({
      id: mangas.id,
      title: mangas.title,
      sourceProvider: mangas.sourceProvider,
      externalId: mangas.externalId,
      coverUrl: mangas.coverUrl,
      coverSourceUrl: mangas.coverSourceUrl,
    })
    .from(mangas)
    .where(eq(mangas.sourceProvider, 'mangadex'));

  const targets = options?.forceAll
    ? rows
    : rows.filter((r) => !r.coverUrl || !r.coverSourceUrl);

  let updated = 0;
  let failed = 0;
  const details: Array<{ title: string; status: string; coverUrl: string | null }> = [];

  for (const row of targets) {
    if (!row.externalId || !isValidMangaDexId(row.externalId)) {
      failed += 1;
      details.push({ title: row.title, status: 'INVALID_ID', coverUrl: row.coverUrl });
      continue;
    }

    try {
      const raw = await fetchMangaDexById(row.externalId);
      if (!raw) {
        failed += 1;
        details.push({ title: row.title, status: 'NOT_FOUND', coverUrl: row.coverUrl });
        continue;
      }

      const mapped = mapMangaDexPayload(raw, row.title);
      if (!mapped.coverUrl) {
        failed += 1;
        await db
          .update(mangas)
          .set({ importStatus: 'NEEDS_REVIEW', lastSyncedAt: new Date(), updatedAt: new Date() })
          .where(eq(mangas.id, row.id));
        details.push({ title: row.title, status: 'NEEDS_REVIEW', coverUrl: null });
        continue;
      }

      await db
        .update(mangas)
        .set({
          coverUrl: mapped.coverUrl,
          coverSourceUrl: mapped.coverSourceUrl,
          importStatus: 'APPROVED',
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(mangas.id, row.id));
      updated += 1;
      details.push({ title: row.title, status: 'UPDATED', coverUrl: mapped.coverUrl });
      await sleep(220);
    } catch {
      failed += 1;
      details.push({ title: row.title, status: 'ERROR', coverUrl: row.coverUrl });
    }
  }

  return { checked: targets.length, updated, failed, details };
}
