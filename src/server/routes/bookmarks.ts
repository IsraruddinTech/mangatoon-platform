import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { bookmarks, mangas } from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { hydrateMangas } from './comics.ts';

const router = Router();

router.use(requireAuth);

router.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const userBookmarks = await db
      .select({
        id: bookmarks.id,
        mangaId: bookmarks.mangaId,
        createdAt: bookmarks.createdAt,
      })
      .from(bookmarks)
      .where(eq(bookmarks.userId, userId))
      .orderBy(desc(bookmarks.createdAt));

    if (userBookmarks.length === 0) {
      res.json({ items: [] });
      return;
    }

    const mangaIds = userBookmarks.map((b) => b.mangaId);
    const mangaRows = await db.select().from(mangas).where(inArray(mangas.id, mangaIds));
    const hydrated = await hydrateMangas(mangaRows);
    const mangaMap = new Map(hydrated.map((m) => [m.id, m]));

    const items = userBookmarks
      .map((b) => {
        const manga = mangaMap.get(b.mangaId);
        if (!manga) return null;
        return {
          bookmarkId: b.id,
          bookmarkedAt: b.createdAt,
          manga,
        };
      })
      .filter(Boolean);

    res.json({ items });
  } catch (error) {
    console.error('Failed to fetch bookmarks:', error);
    res.status(500).json({ error: 'Gagal memuat daftar bookmark Anda.' });
  }
});

router.post('/:mangaId', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    if (!Number.isInteger(mangaId) || mangaId <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    const [exists] = await db
      .select({ id: mangas.id })
      .from(mangas)
      .where(eq(mangas.id, mangaId))
      .limit(1);

    if (!exists) {
      res.status(404).json({ error: 'Komik tidak ditemukan.' });
      return;
    }

    await db
      .insert(bookmarks)
      .values({ userId, mangaId })
      .onConflictDoNothing();

    res.status(201).json({ bookmarked: true, mangaId });
  } catch (error) {
    console.error('Failed to add bookmark:', error);
    res.status(500).json({ error: 'Gagal menambahkan komik ke bookmark.' });
  }
});

router.delete('/:mangaId', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const mangaId = Number.parseInt(String(req.params['mangaId'] ?? ''), 10);
    if (!Number.isInteger(mangaId) || mangaId <= 0) {
      res.status(400).json({ error: 'ID komik tidak valid.' });
      return;
    }

    await db
      .delete(bookmarks)
      .where(and(eq(bookmarks.userId, userId), eq(bookmarks.mangaId, mangaId)));

    res.json({ bookmarked: false, mangaId });
  } catch (error) {
    console.error('Failed to remove bookmark:', error);
    res.status(500).json({ error: 'Gagal menghapus komik dari bookmark.' });
  }
});

export default router;
