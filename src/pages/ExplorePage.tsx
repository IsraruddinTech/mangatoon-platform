import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { ComicCard } from '../components/ComicCard';
import { apiRequest } from '../lib/api';
import type { Comic, Genre } from '../types/comic';
import { resolveCanonicalGenreSlug } from '../utils/genreDiscovery';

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
  facets?: {
    countries: string[];
    years: number[];
  };
}

export function ExplorePage({ queryString, onNavigate }: ExplorePageProps) {
  const params = new URLSearchParams(queryString);
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [type, setType] = useState(params.get('type') ?? '');
  const [genre, setGenre] = useState(resolveCanonicalGenreSlug(params.get('genre') ?? ''));
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [country, setCountry] = useState(params.get('country') ?? '');
  const [year, setYear] = useState(params.get('year') ?? '');
  const [sort, setSort] = useState(params.get('sort') ?? 'popular');
  const [page, setPage] = useState(Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const [genres, setGenres] = useState<Genre[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [years, setYears] = useState<number[]>([]);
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
    setGenre(resolveCanonicalGenreSlug(p.get('genre') ?? ''));
    setStatus(p.get('status') ?? '');
    setCountry(p.get('country') ?? '');
    setYear(p.get('year') ?? '');
    setSort(p.get('sort') ?? 'popular');
    setPage(Number.parseInt(p.get('page') ?? '1', 10) || 1);
  }, [queryString]);

  // 350ms debounced search
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === q) return;
    const timer = window.setTimeout(() => {
      setPage(1);
      setQ(trimmed);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, q]);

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
      if (country) qs.set('country', country);
      if (year) qs.set('year', year);
      if (sort) qs.set('sort', sort);
      qs.set('page', String(page));
      qs.set('limit', '12');

      const res = await apiRequest<ExploreResponse>(`/api/mangas?${qs.toString()}`);
      setItems(res.items);
      setPagination(res.pagination);
      if (res.facets) {
        if (res.facets.countries.length > 0) setCountries(res.facets.countries);
        if (res.facets.years.length > 0) setYears(res.facets.years);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat koleksi komik.');
    } finally {
      setLoading(false);
    }
  }, [q, type, genre, status, country, year, sort, page]);

  useEffect(() => {
    fetchComics();
  }, [fetchComics]);

  const syncExploreUrl = useCallback(
    (overrides: Partial<{
      q: string;
      type: string;
      genre: string;
      status: string;
      country: string;
      year: string;
      sort: string;
      page: number;
    }>) => {
      if (window.location.pathname !== '/explore') return;
      const next = { q, type, genre, status, country, year, sort, page, ...overrides };
      const qs = new URLSearchParams();
      if (next.q) qs.set('q', next.q);
      if (next.type) qs.set('type', next.type);
      if (next.genre) qs.set('genre', next.genre);
      if (next.status) qs.set('status', next.status);
      if (next.country) qs.set('country', next.country);
      if (next.year) qs.set('year', next.year);
      if (next.sort && next.sort !== 'popular') qs.set('sort', next.sort);
      if (next.page > 1) qs.set('page', String(next.page));
      const nextSearch = qs.toString();
      const nextUrl = nextSearch ? `/explore?${nextSearch}` : '/explore';
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState({}, '', nextUrl);
      }
    },
    [q, type, genre, status, country, year, sort, page],
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setPage(1);
    setQ(trimmed);
    syncExploreUrl({ q: trimmed, page: 1 });
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setQ('');
    setType('');
    setGenre('');
    setStatus('');
    setCountry('');
    setYear('');
    setSort('popular');
    setPage(1);
    syncExploreUrl({ q: '', type: '', genre: '', status: '', country: '', year: '', sort: 'popular', page: 1 });
  };

  const activeGenreName = genres.find((g) => g.slug === genre)?.name ?? genre;
  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (q) activeChips.push({ key: 'q', label: `Pencarian: "${q}"`, onClear: () => { setSearchInput(''); setQ(''); setPage(1); syncExploreUrl({ q: '', page: 1 }); } });
  if (type) activeChips.push({ key: 'type', label: `Jenis: ${type}`, onClear: () => { setType(''); setPage(1); syncExploreUrl({ type: '', page: 1 }); } });
  if (genre) activeChips.push({ key: 'genre', label: `Genre: ${activeGenreName}`, onClear: () => { setGenre(''); setPage(1); syncExploreUrl({ genre: '', page: 1 }); } });
  if (status) activeChips.push({ key: 'status', label: `Status: ${status}`, onClear: () => { setStatus(''); setPage(1); syncExploreUrl({ status: '', page: 1 }); } });
  if (country) activeChips.push({ key: 'country', label: `Negara: ${country}`, onClear: () => { setCountry(''); setPage(1); syncExploreUrl({ country: '', page: 1 }); } });
  if (year) activeChips.push({ key: 'year', label: `Tahun: ${year}`, onClear: () => { setYear(''); setPage(1); syncExploreUrl({ year: '', page: 1 }); } });

  const hasActiveFilter = activeChips.length > 0 || sort !== 'popular';

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Explore Komik</h1>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Temukan Manga, Manhwa, dan Manhua berdasarkan judul, genre, negara, tahun rilis, dan
            popularitas.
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          <form onSubmit={handleSearchSubmit} className="lg:col-span-4 flex gap-2">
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
                placeholder="Cari judul atau author..."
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

          <div className="lg:col-span-2">
            <label htmlFor="filter-genre" className="sr-only">
              Filter berdasarkan genre
            </label>
            <select
              id="filter-genre"
              value={genre}
              onChange={(e) => {
                const nextGenre = e.target.value;
                setGenre(nextGenre);
                setPage(1);
                syncExploreUrl({ genre: nextGenre, page: 1 });
              }}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-3 py-2.5 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Semua Genre</option>
              {genres.map((g) => (
                <option key={g.id} value={g.slug}>
                  {g.name} ({g.mangaCount ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="filter-country" className="sr-only">
              Filter berdasarkan negara
            </label>
            <select
              id="filter-country"
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-3 py-2.5 text-sm text-white focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Semua Negara</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-1">
            <label htmlFor="filter-year" className="sr-only">
              Filter berdasarkan tahun rilis
            </label>
            <select
              id="filter-year"
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] px-2.5 py-2.5 text-sm text-white font-mono-num focus:border-[#E11D48] focus:outline-none"
            >
              <option value="">Tahun</option>
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-2">
            <label htmlFor="filter-sort" className="sr-only">
              Urutkan komik
            </label>
            <div className="relative flex-1">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <select
                id="filter-sort"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0E1016] py-2.5 pl-9 pr-3 text-sm text-white focus:border-[#E11D48] focus:outline-none"
              >
                <option value="popular">Terpopuler</option>
                <option value="latest">Update Terbaru</option>
                <option value="rating">Rating Tertinggi</option>
                <option value="title">Judul A–Z</option>
              </select>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0E1016] px-3 py-2.5 text-sm text-zinc-300 hover:text-white hover:border-white/25 transition-colors whitespace-nowrap shrink-0"
                title="Reset semua filter"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Reset</span>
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

        {/* Active Filter Indicator */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3.5">
            <span className="text-xs text-zinc-500">Filter aktif:</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E11D48]/35 bg-[#E11D48]/10 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-[#E11D48]/20 transition-colors"
              >
                {chip.label}
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[2/3] animate-pulse rounded-lg bg-[#141720]" />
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
            Coba ubah kata kunci pencarian atau atur ulang filter genre, negara, tahun, jenis, dan
            status komik.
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
