import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  BookOpen,
  Clock,
  Heart,
  History,
  Lock,
  Trash2,
} from 'lucide-react';
import { CoverImage } from '../components/CoverImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import type {
  BookmarkItem,
  Genre,
  ReadingHistoryItem,
  ReadingProgressItem,
  UserReadingStats,
} from '../types/comic';

interface LibraryPageProps {
  onNavigate: (path: string) => void;
}

type LibraryTab = 'bookmarks' | 'continue' | 'history' | 'genres' | 'stats';
type BookmarkSort = 'newest' | 'title' | 'rating';

export function LibraryPage({ onNavigate }: LibraryPageProps) {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const initialTab = (() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'continue' || t === 'history' || t === 'genres' || t === 'stats') return t;
    return 'bookmarks';
  })();

  const [activeTab, setActiveTab] = useState<LibraryTab>(initialTab);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bookmarkSort, setBookmarkSort] = useState<BookmarkSort>('newest');
  const [progressItems, setProgressItems] = useState<ReadingProgressItem[]>([]);
  const [historyItems, setHistoryItems] = useState<ReadingHistoryItem[]>([]);
  const [allGenres, setAllGenres] = useState<Genre[]>([]);
  const [favoriteGenreIds, setFavoriteGenreIds] = useState<number[]>([]);
  const [stats, setStats] = useState<UserReadingStats | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [savingGenres, setSavingGenres] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [bmRes, progRes, histRes, genreRes, favRes, profRes] = await Promise.all([
        apiRequest<{ items: BookmarkItem[] }>('/api/bookmarks'),
        apiRequest<{ items: ReadingProgressItem[] }>('/api/reading-progress'),
        apiRequest<{ items: ReadingHistoryItem[] }>('/api/reading-history'),
        apiRequest<{ genres: Genre[] }>('/api/genres'),
        apiRequest<{ genres: Genre[] }>('/api/profile/genres'),
        apiRequest<{ stats: UserReadingStats }>('/api/profile'),
      ]);
      setBookmarks(bmRes.items ?? []);
      setProgressItems(progRes.items ?? []);
      setHistoryItems(histRes.items ?? []);
      setAllGenres(genreRes.genres ?? []);
      setFavoriteGenreIds((favRes.genres ?? []).map((g) => g.id));
      setStats(profRes.stats ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data perpustakaan.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) loadAll();
  }, [authLoading, loadAll]);

  const sortedBookmarks = useMemo(() => {
    const copy = [...bookmarks];
    if (bookmarkSort === 'title') {
      copy.sort((a, b) => a.manga.title.localeCompare(b.manga.title));
    } else if (bookmarkSort === 'rating') {
      copy.sort((a, b) => b.manga.rating - a.manga.rating);
    } else {
      copy.sort(
        (a, b) =>
          new Date(b.bookmarkedAt).getTime() - new Date(a.bookmarkedAt).getTime(),
      );
    }
    return copy;
  }, [bookmarks, bookmarkSort]);

  const handleRemoveBookmark = async (mangaId: number, title: string) => {
    setRemovingId(mangaId);
    try {
      await apiRequest(`/api/bookmarks/${mangaId}`, { method: 'DELETE' });
      setBookmarks((prev) => prev.filter((item) => item.manga.id !== mangaId));
      showToast(`"${title}" dihapus dari My Library.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus bookmark.', 'error');
    } finally {
      setRemovingId(null);
    }
  };

  const handleDeleteHistoryItem = async (id: number) => {
    try {
      await apiRequest(`/api/reading-history/${id}`, { method: 'DELETE' });
      setHistoryItems((prev) => prev.filter((h) => h.id !== id));
      showToast('Entri riwayat dihapus.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus riwayat.', 'error');
    }
  };

  const handleClearHistory = async () => {
    try {
      await apiRequest('/api/reading-history', { method: 'DELETE' });
      setHistoryItems([]);
      setConfirmClearHistory(false);
      showToast('Seluruh riwayat bacaan dibersihkan.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membersihkan riwayat.', 'error');
    }
  };

  const toggleGenre = (id: number) => {
    setFavoriteGenreIds((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id],
    );
  };

  const handleSaveGenres = async () => {
    setSavingGenres(true);
    try {
      const res = await apiRequest<{ genres: Genre[] }>('/api/profile/genres', {
        method: 'PUT',
        body: JSON.stringify({ genreIds: favoriteGenreIds }),
      });
      setFavoriteGenreIds((res.genres ?? []).map((g) => g.id));
      showToast('Preferensi genre favorit tersimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan genre favorit.', 'error');
    } finally {
      setSavingGenres(false);
    }
  };

  if (authLoading || loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 space-y-6">
        <div className="h-9 w-48 animate-pulse rounded bg-[#141720]" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-44 animate-pulse rounded-xl bg-[#141720]" />
          ))}
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-md rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1C202E] text-[#E11D48]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Login Diperlukan</h1>
          <p className="text-sm text-[#9EA4B4]">
            Masuk ke akun MangaToon Anda untuk menyimpan bookmark, melanjutkan bacaan, mengatur
            genre favorit, dan melihat statistik membaca.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/auth')}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors"
          >
            Masuk ke Akun
          </button>
        </div>
      </main>
    );
  }

  const tabs: Array<{ id: LibraryTab; label: string; count?: number; icon: typeof Bookmark }> = [
    { id: 'bookmarks', label: 'Bookmark', count: bookmarks.length, icon: Bookmark },
    { id: 'continue', label: 'Lanjutkan Membaca', count: progressItems.length, icon: BookOpen },
    { id: 'history', label: 'Riwayat Bacaan', count: historyItems.length, icon: History },
    { id: 'genres', label: 'Genre Favorit', count: favoriteGenreIds.length, icon: Heart },
    { id: 'stats', label: 'Statistik', icon: BarChart3 },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">My Library</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Kelola koleksi pribadi, progres bacaan, dan preferensi akun {user.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/profile')}
          className="text-sm font-medium text-[#E11D48] hover:text-rose-400 self-start sm:self-auto"
        >
          Kelola Profil →
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.08] pb-4" role="tablist">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#E11D48] text-white'
                  : 'border border-white/[0.08] bg-[#13151C] text-zinc-300 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
              {typeof tab.count === 'number' && (
                <span className="font-mono-num text-xs opacity-80">({tab.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-[#13151C] p-6 text-center space-y-3">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={loadAll}
            className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* TAB 1: BOOKMARKS */}
      {!error && activeTab === 'bookmarks' && (
        <section className="space-y-5">
          {bookmarks.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-400 font-mono-num">
                {bookmarks.length} komik tersimpan
              </span>
              <select
                aria-label="Urutkan bookmark"
                value={bookmarkSort}
                onChange={(e) => setBookmarkSort(e.target.value as BookmarkSort)}
                className="rounded-lg border border-white/[0.1] bg-[#13151C] px-3 py-1.5 text-xs text-white focus:border-[#E11D48] focus:outline-none"
              >
                <option value="newest">Terbaru Disimpan</option>
                <option value="title">Judul A–Z</option>
                <option value="rating">Rating Tertinggi</option>
              </select>
            </div>
          )}

          {sortedBookmarks.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-12 text-center space-y-4">
              <Bookmark className="mx-auto h-7 w-7 text-zinc-500" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-white">
                Belum ada komik di bookmark
              </h2>
              <p className="text-sm text-[#9EA4B4] max-w-md mx-auto">
                Jelajahi katalog dan klik &ldquo;Add to Bookmark&rdquo; pada halaman detail komik.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/explore')}
                className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
              >
                Jelajahi Komik
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {sortedBookmarks.map(({ bookmarkId, manga }) => (
                <article
                  key={bookmarkId}
                  className="flex gap-4 rounded-xl border border-white/[0.08] bg-[#13151C] p-4 hover:border-white/[0.16] transition-colors"
                >
                  <a
                    href={`/comic/${manga.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/comic/${manga.slug}`);
                    }}
                    className="relative w-24 shrink-0 overflow-hidden rounded-lg bg-[#0E1017] border border-white/[0.06] aspect-[2/3]"
                  >
                    <CoverImage
                      src={manga.coverUrl}
                      alt={`Sampul ${manga.title}`}
                      title={manga.title}
                      loading="lazy"
                      decoding="async"
                      showFallbackTitle={false}
                      iconClassName="h-6 w-6 text-zinc-500"
                      className="h-full w-full object-contain object-center"
                    />
                  </a>
                  <div className="flex flex-1 flex-col justify-between min-w-0">
                    <div className="space-y-1">
                      <div className="text-xs text-[#9EA4B4]">
                        {manga.type} · {manga.status}
                      </div>
                      <a
                        href={`/comic/${manga.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/comic/${manga.slug}`);
                        }}
                        className="block font-display text-base font-bold text-white hover:text-[#E11D48] truncate"
                      >
                        {manga.title}
                      </a>
                      <p className="text-xs text-zinc-400 truncate">
                        {manga.genres.map((g) => g.name).join(' / ') || manga.author}
                      </p>
                      {manga.latestChapter && (
                        <p className="text-xs text-rose-400 font-mono-num pt-1 truncate">
                          Update: Ch. {manga.latestChapter.chapterNumber}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          manga.latestChapter
                            ? onNavigate(`/read/${manga.slug}/${manga.latestChapter.id}`)
                            : onNavigate(`/comic/${manga.slug}`)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C]"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Baca
                      </button>
                      <button
                        type="button"
                        disabled={removingId === manga.id}
                        onClick={() => handleRemoveBookmark(manga.id, manga.title)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Hapus
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: CONTINUE READING */}
      {!error && activeTab === 'continue' && (
        <section className="space-y-4">
          {progressItems.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-12 text-center space-y-3">
              <BookOpen className="mx-auto h-7 w-7 text-zinc-500" aria-hidden="true" />
              <p className="text-sm text-zinc-300 font-medium">Belum ada progres bacaan</p>
              <p className="text-xs text-zinc-500">
                Saat Anda membuka chapter di Reader, posisi baca akan tersimpan otomatis.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {progressItems.map((item) => (
                <article
                  key={item.id}
                  className="flex gap-4 rounded-xl border border-white/[0.08] bg-[#13151C] p-4"
                >
                  <div className="w-20 shrink-0 overflow-hidden rounded-lg bg-[#0E1017] aspect-[2/3]">
                    <CoverImage
                      src={item.manga.coverUrl}
                      alt={`Sampul ${item.manga.title}`}
                      title={item.manga.title}
                      loading="lazy"
                      showFallbackTitle={false}
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div className="flex flex-1 flex-col justify-between min-w-0">
                    <div>
                      <p className="font-display text-sm font-bold text-white truncate">
                        {item.manga.title}
                      </p>
                      <p className="text-xs text-zinc-400 font-mono-num mt-0.5">
                        Ch. {item.chapter.chapterNumber} · Hal. {item.pageNumber}
                      </p>
                    </div>
                    <div className="space-y-2 mt-3">
                      <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#E11D48]"
                          style={{ width: `${Math.min(100, Math.max(4, item.scrollPercent))}%` }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/read/${item.manga.slug}/${item.chapterId}?resume=1`)
                        }
                        className="rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C]"
                      >
                        Lanjutkan ({Math.round(item.scrollPercent)}%)
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: READING HISTORY */}
      {!error && activeTab === 'history' && (
        <section className="space-y-4">
          {historyItems.length > 0 && (
            <div className="flex items-center justify-end gap-2">
              {confirmClearHistory ? (
                <>
                  <span className="text-xs text-zinc-400">Hapus semua riwayat?</span>
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Ya, Bersihkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(false)}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300"
                  >
                    Batal
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearHistory(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-500/50 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Bersihkan Riwayat
                </button>
              )}
            </div>
          )}

          {historyItems.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-12 text-center space-y-3">
              <History className="mx-auto h-7 w-7 text-zinc-500" aria-hidden="true" />
              <p className="text-sm text-zinc-300 font-medium">Riwayat bacaan kosong</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#13151C] overflow-hidden">
              {historyItems.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-[#181B25]"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(`/read/${entry.manga.slug}/${entry.chapterId}`)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1"
                  >
                    <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-[#0E1017]">
                      <CoverImage
                        src={entry.manga.coverUrl}
                        alt={entry.manga.title}
                        title={entry.manga.title}
                        showFallbackTitle={false}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {entry.manga.title}
                      </p>
                      <p className="flex items-center gap-1.5 text-xs text-zinc-400 font-mono-num">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Ch. {entry.chapter.chapterNumber} · Hal. {entry.pageNumber} ·{' '}
                        {new Date(entry.lastReadAt).toLocaleDateString('id-ID')}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteHistoryItem(entry.id)}
                    aria-label="Hapus item riwayat"
                    className="p-2 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: FAVORITE GENRES */}
      {!error && activeTab === 'genres' && (
        <section className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Preferensi Genre Favorit
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Pilih genre yang paling Anda sukai untuk menyempurnakan rekomendasi di beranda.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
            {allGenres.map((genre) => {
              const selected = favoriteGenreIds.includes(genre.id);
              return (
                <button
                  key={genre.id}
                  type="button"
                  onClick={() => toggleGenre(genre.id)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#E11D48] bg-[#E11D48]/15 text-white'
                      : 'border-white/[0.08] bg-[#0E1016] text-zinc-300 hover:border-white/25'
                  }`}
                >
                  {genre.name}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingGenres}
              onClick={handleSaveGenres}
              className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
            >
              {savingGenres ? 'Menyimpan...' : 'Simpan Preferensi'}
            </button>
          </div>
        </section>
      )}

      {/* TAB 5: READING STATS */}
      {!error && activeTab === 'stats' && stats && (
        <section className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5">
              <p className="text-xs text-zinc-400">Komik di Bookmark</p>
              <p className="mt-2 font-display text-3xl font-bold font-mono-num text-white">
                {stats.totalBookmarks}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5">
              <p className="text-xs text-zinc-400">Judul Dibaca</p>
              <p className="mt-2 font-display text-3xl font-bold font-mono-num text-white">
                {stats.totalComicsRead}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5">
              <p className="text-xs text-zinc-400">Chapter Dibaca</p>
              <p className="mt-2 font-display text-3xl font-bold font-mono-num text-white">
                {stats.totalChaptersRead}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5">
              <p className="text-xs text-zinc-400">Aktivitas Terakhir</p>
              <p className="mt-2 font-display text-3xl font-bold font-mono-num text-white">
                {stats.recentActivityCount}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">Genre Teratas Anda</h2>
            {stats.topGenres.length === 0 ? (
              <p className="text-sm text-zinc-400">
                Belum cukup data. Tambahkan bookmark atau baca beberapa chapter terlebih dahulu.
              </p>
            ) : (
              <div className="space-y-3">
                {stats.topGenres.map((g) => (
                  <div key={g.id} className="flex items-center justify-between text-sm">
                    <span className="text-zinc-200">{g.name}</span>
                    <span className="font-mono-num text-xs text-zinc-400">{g.count} komik</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
