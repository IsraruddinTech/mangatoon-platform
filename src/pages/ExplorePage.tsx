import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { ComicCard } from '../components/ComicCard';
import { apiRequest } from '../lib/api';
import type { Comic, Genre } from '../types/comic';

interface ExplorePageProps {
  queryString: string;
  onNavigate: (path: string) => void;
}

interface ExploreResponse {
  items: Comic[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export function ExplorePage({ queryString, onNavigate }: ExplorePageProps) {
  const params = new URLSearchParams(queryString);
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [type, setType] = useState(params.get('type') ?? '');
  const [genre, setGenre] = useState(params.get('genre') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [sort, setSort] = useState(params.get('sort') ?? 'popular');
  const [page, setPage] = useState(Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const [genres, setGenres] = useState<Genre[]>([]);
  const [items, setItems] = useState<Comic[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sync when URL query changes externally (e.g. clicking Popular/Latest in Navbar)
  useEffect(() => {
    const p = new URLSearchParams(queryString);
    const nextQ = p.get('q') ?? '';
    setSearchInput(nextQ);
    setQ(nextQ);
    setType(p.get('type') ?? '');
    setGenre(p.get('genre') ?? '');
    setStatus(p.get('status') ?? '');
    setSort(p.get('sort') ?? 'popular');
    setPage(Number.parseInt(p.get('page') ?? '1', 10) || 1);
  }, [queryString]);

  useEffect(() => {
    apiRequest<{ genres: Genre[] }>('/api/genres')
      .then((res) => setGenres(res.genres))
      .catch(() => {});
  }, []);

  const fetchComics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (type) qs.set('type', type);
      if (genre) qs.set('genre', genre);
      if (status) qs.set('status', status);
      if (sort) qs.set('sort', sort);
      qs.set('page', String(page));
      qs.set('limit', '12');

      const res = await apiRequest<ExploreResponse>(`/api/mangas?${qs.toString()}`);
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat koleksi komik.');
    } finally {
      setLoading(false);
    }
  }, [q, type, genre, status, sort, page]);

  useEffect(() => {
    fetchComics();
  }, [fetchComics]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setQ('');
    setType('');
    setGenre('');
    setStatus('');
    setSort('popular');
    setPage(1);
  };

  const hasActiveFilter = Boolean(q || type || genre || status || sort !== 'popular');

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Explore Komik</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Temukan Manga, Manhwa, dan Manhua berdasarkan judul, genre, status, dan popularitas.
          </p>
        </div>
        <p className="text-sm text-[#A1A6B5] font-mono-num">
          {loading ? 'Memuat...' : `${pagination.total} judul ditemukan`}
        </p>
      </div>

      {/* Filter & Search Toolbar */}
      <section
        aria-label="Pencarian dan filter komik"
        className="rounded-xl border border-white/[0.08] bg-[#13151C] p-5 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleSearchSubmit} className="lg:col-span-5 flex gap-2">
            <div className="relative flex-1">
              <label htmlFor="explore-search" className="sr-only">
                Cari komik berdasarkan judul atau author
              </label>
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                id="explore-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari judul komik atau nama author..."
                className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#E11D48] focus:outline-none focus:ring-1 focus:ring-[#E11D48]"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-[#E11D48] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap shrink-0"
            >
              Cari
            </button>
          </form>

          <div className="lg:col-span-3">
            <label htmlFor="filter-genre" className="sr-only">
              Filter berdasarkan genre
            </label>
            <select
              id="filter-genre"
              value={genre}
              onChange={(e) => {
                setGenre(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-3.5 py-2.5 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Semua Genre</option>
              {genres.map((g) => (
                <option key={g.id} value={g.slug}>
                  {g.name} ({g.mangaCount ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-4 flex items-center gap-2">
            <label htmlFor="filter-sort" className="sr-only">
              Urutkan komik
            </label>
            <div className="relative flex-1">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <select
                id="filter-sort"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-10 pr-3 text-sm text-white focus:border-[#E11D48] focus:outline-none"
              >
                <option value="popular">Urutkan: Terpopuler</option>
                <option value="latest">Urutkan: Update Terbaru</option>
                <option value="rating">Urutkan: Rating Tertinggi</option>
                <option value="title">Urutkan: Judul A–Z</option>
              </select>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0E1016] px-3.5 py-2.5 text-sm text-zinc-300 hover:text-white hover:border-white/25 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Segmented Controls: Type & Status */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-400 mr-1">Jenis:</span>
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#0E1016] p-1 border border-white/[0.06]">
              {['', 'Manga', 'Manhwa', 'Manhua'].map((item) => (
                <button
                  key={item || 'all'}
                  type="button"
                  onClick={() => {
                    setType(item);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    type === item
                      ? 'bg-[#E11D48] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {item || 'Semua'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-400 mr-1">Status:</span>
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#0E1016] p-1 border border-white/[0.06]">
              {['', 'Ongoing', 'Completed', 'Hiatus'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => {
                    setStatus(st);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    status === st
                      ? 'bg-[#E11D48] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {st || 'Semua'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[3/4] animate-pulse rounded-lg bg-[#141720]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-[#141720]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-[#141720]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/30 bg-[#141720] p-8 text-center space-y-3">
          <p className="text-sm text-rose-300">{error}</p>
          <button
            type="button"
            onClick={fetchComics}
            className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Muat Ulang
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-12 text-center space-y-4">
          <h2 className="font-display text-xl font-semibold text-white">
            Tidak ada komik yang cocok
          </h2>
          <p className="text-sm text-[#9EA4B4] max-w-md mx-auto">
            Coba ubah kata kunci pencarian atau atur ulang filter genre, jenis, dan status komik.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Tampilkan Semua Komik
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {items.map((comic) => (
              <ComicCard
                key={comic.id}
                comic={comic}
                onNavigate={onNavigate}
                showLatestChapter={sort === 'latest'}
              />
            ))}
          </div>

          {pagination.totalPages > 1 && (
            <nav
              aria-label="Navigasi halaman koleksi"
              className="flex items-center justify-center gap-3 pt-4"
            >
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13151C] px-3.5 py-2 text-sm text-zinc-200 hover:bg-[#191C26] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Sebelumnya
              </button>
              <span className="text-sm text-zinc-400 font-mono-num">
                Halaman {pagination.page} dari {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13151C] px-3.5 py-2 text-sm text-zinc-200 hover:bg-[#191C26] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Berikutnya
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
