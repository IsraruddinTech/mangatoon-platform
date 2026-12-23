import { useCallback, useEffect, useState } from 'react';
import { Bookmark, BookOpen, Lock, Trash2 } from 'lucide-react';
import { CoverImage } from '../components/CoverImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import type { BookmarkItem } from '../types/comic';

interface LibraryPageProps {
  onNavigate: (path: string) => void;
}

export function LibraryPage({ onNavigate }: LibraryPageProps) {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<BookmarkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);

  const loadBookmarks = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ items: BookmarkItem[] }>('/api/bookmarks');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar bookmark.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      loadBookmarks();
    }
  }, [authLoading, loadBookmarks]);

  const handleRemove = async (mangaId: number, title: string) => {
    setRemovingId(mangaId);
    try {
      await apiRequest(`/api/bookmarks/${mangaId}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((item) => item.manga.id !== mangaId));
      showToast(`"${title}" dihapus dari My Library.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus bookmark.', 'error');
    } finally {
      setRemovingId(null);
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
            Masuk ke akun MangaToon Anda untuk menyimpan dan mengakses koleksi komik pribadi di My
            Library.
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

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">My Library</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Koleksi komik yang disimpan pada akun {user.name}.
          </p>
        </div>
        <span className="text-sm text-[#A1A6B5] font-mono-num">{items.length} komik tersimpan</span>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-[#13151C] p-8 text-center space-y-3">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={loadBookmarks}
            className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white"
          >
            Coba Lagi
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1C202E] text-zinc-400">
            <Bookmark className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-semibold text-white">
            Belum ada komik di bookmark
          </h2>
          <p className="text-sm text-[#9EA4B4] max-w-md mx-auto">
            Jelajahi katalog kami dan klik tombol &ldquo;Add to Bookmark&rdquo; pada halaman detail
            komik untuk menyimpannya di sini.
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
          {items.map(({ bookmarkId, manga }) => (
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
                    className="block font-display text-base font-bold text-white hover:text-[#E11D48] transition-colors line-clamp-1"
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
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Baca
                  </button>
                  <button
                    type="button"
                    disabled={removingId === manga.id}
                    onClick={() => handleRemove(manga.id, manga.title)}
                    aria-label={`Hapus ${manga.title} dari bookmark`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-500/50 hover:text-rose-300 transition-colors disabled:opacity-50 whitespace-nowrap"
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
    </main>
  );
}
