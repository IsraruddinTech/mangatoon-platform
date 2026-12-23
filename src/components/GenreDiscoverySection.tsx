import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  Coffee,
  Compass,
  Drama,
  Eye,
  Folder,
  Ghost,
  Globe,
  GraduationCap,
  Heart,
  HeartHandshake,
  Landmark,
  type LucideIcon,
  Moon,
  Orbit,
  RotateCw,
  Search,
  SearchX,
  Smile,
  Swords,
  Trophy,
  Users,
  WandSparkles,
  X,
  Zap,
} from 'lucide-react';
import { CoverImage } from './CoverImage';
import type { Genre } from '../types/comic';
import {
  filterGenresByQuery,
  type GenreGroupId,
  getPopularGenres,
  groupGenresIntoThemes,
} from '../utils/genreDiscovery';

interface GenreDiscoverySectionProps {
  id?: string;
  genres: Genre[];
  totalComics?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onNavigate: (path: string) => void;
  asPage?: boolean;
}

const SESSION_STORAGE_KEY = 'mangatoon_open_genre_groups';

const GENRE_ICON_MAP: Record<string, LucideIcon> = {
  action: Zap,
  adventure: Compass,
  comedy: Smile,
  drama: Drama,
  family: Users,
  fantasy: WandSparkles,
  historical: Landmark,
  horror: Ghost,
  isekai: Globe,
  'martial-arts': Swords,
  mystery: Search,
  psychological: Brain,
  reincarnation: RotateCw,
  romance: Heart,
  'school-life': GraduationCap,
  'science-fiction': Orbit,
  'sci-fi': Orbit,
  'slice-of-life': Coffee,
  sports: Trophy,
  supernatural: Moon,
  thriller: Eye,
};

const GROUP_ICON_MAP: Record<GenreGroupId, LucideIcon> = {
  'action-adventure': Swords,
  'fantasy-supernatural': WandSparkles,
  'drama-lifestyle': HeartHandshake,
  'mystery-suspense': Eye,
  historical: Landmark,
  other: Folder,
};

function getGenreIcon(slug: string, name: string): LucideIcon {
  const normalizedSlug = slug.trim().toLowerCase();
  if (GENRE_ICON_MAP[normalizedSlug]) return GENRE_ICON_MAP[normalizedSlug];
  const normalizedName = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (GENRE_ICON_MAP[normalizedName]) return GENRE_ICON_MAP[normalizedName];
  if (normalizedSlug.includes('sci') || normalizedName.includes('science')) return Orbit;
  if (normalizedSlug.includes('action') || normalizedName.includes('action')) return Zap;
  if (normalizedSlug.includes('fantasy') || normalizedName.includes('fantasy')) return WandSparkles;
  if (normalizedSlug.includes('romance') || normalizedName.includes('romance')) return Heart;
  if (normalizedSlug.includes('horror') || normalizedName.includes('horror')) return Ghost;
  if (normalizedSlug.includes('comedy') || normalizedName.includes('comedy')) return Smile;
  if (normalizedSlug.includes('sport') || normalizedName.includes('sport')) return Trophy;
  if (normalizedSlug.includes('mystery') || normalizedName.includes('mystery')) return Search;
  if (normalizedSlug.includes('advent') || normalizedName.includes('advent')) return Compass;
  return BookOpen;
}

const POPULAR_GRADIENTS = [
  'from-[#2D1520] via-[#171923] to-[#0B0C10]',
  'from-[#1E2235] via-[#141722] to-[#0B0C10]',
  'from-[#261A2E] via-[#151722] to-[#0B0C10]',
  'from-[#16242C] via-[#131720] to-[#0B0C10]',
  'from-[#2A1D1B] via-[#151720] to-[#0B0C10]',
];

function readSavedOpenGroups(): Set<GenreGroupId> {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is GenreGroupId => typeof v === 'string'));
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
  return new Set();
}

function saveOpenGroups(groups: Set<GenreGroupId>): void {
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(Array.from(groups)));
  } catch {
    // Ignore storage write errors
  }
}

export function GenreDiscoverySkeleton({ id = 'genres' }: { id?: string }) {
  return (
    <section
      id={id}
      aria-busy="true"
      aria-label="Memuat daftar genre"
      className="space-y-10 scroll-mt-24"
    >
      <div className="space-y-3 border-b border-white/[0.08] pb-5">
        <div className="h-8 w-52 animate-pulse rounded-lg bg-[#141720]" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[#141720]" />
        <div className="h-3.5 w-36 animate-pulse rounded bg-[#141720]" />
      </div>

      <div className="space-y-4">
        <div className="h-6 w-36 animate-pulse rounded bg-[#141720]" />
        <div className="flex gap-3 overflow-hidden sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-[120px] w-[72vw] max-w-[260px] shrink-0 animate-pulse rounded-xl border border-white/[0.06] bg-[#13151C] sm:h-[132px] sm:w-auto sm:max-w-none"
            />
          ))}
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="h-6 w-40 animate-pulse rounded bg-[#141720]" />
          <div className="h-10 w-full animate-pulse rounded-lg bg-[#141720] sm:w-72" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-[64px] animate-pulse rounded-xl border border-white/[0.06] bg-[#13151C]"
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function GenreDiscoverySection({
  id = 'genres',
  genres,
  totalComics,
  loading = false,
  error = null,
  onRetry,
  onNavigate,
  asPage = false,
}: GenreDiscoverySectionProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<GenreGroupId>>(() => readSavedOpenGroups());

  // Debounce search input (180ms) while clearing immediately
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const popularGenres = useMemo(() => getPopularGenres(genres, 5), [genres]);
  const allGroups = useMemo(() => groupGenresIntoThemes(genres), [genres]);

  const isSearching = debouncedQuery.length > 0;
  const filteredGenres = useMemo(
    () => (isSearching ? filterGenresByQuery(genres, debouncedQuery) : genres),
    [genres, debouncedQuery, isSearching],
  );
  const visibleGroups = useMemo(
    () => (isSearching ? groupGenresIntoThemes(filteredGenres) : allGroups),
    [isSearching, filteredGenres, allGroups],
  );

  const toggleGroup = (groupId: GenreGroupId) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      saveOpenGroups(next);
      return next;
    });
  };

  const clearSearch = () => {
    setSearchInput('');
    setDebouncedQuery('');
  };

  const HeadingTag = asPage ? 'h1' : 'h2';
  const SubHeadingTag = asPage ? 'h2' : 'h3';

  if (loading) {
    return <GenreDiscoverySkeleton id={id} />;
  }

  if (error) {
    return (
      <section
        id={id}
        className="scroll-mt-24 rounded-xl border border-white/[0.08] bg-[#13151C] p-10 text-center space-y-4"
      >
        <HeadingTag className="font-display text-2xl font-bold text-white">
          Jelajahi Genre
        </HeadingTag>
        <p className="text-sm text-[#9EA4B4] max-w-md mx-auto">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Muat Ulang
          </button>
        )}
      </section>
    );
  }

  const buildExploreUrl = (slug: string) => `/explore?genre=${encodeURIComponent(slug)}`;

  return (
    <section
      id={id}
      aria-labelledby="heading-genres"
      className="space-y-10 scroll-mt-24"
    >
      {/* 1. HEADER SECTION */}
      <div className="border-b border-white/[0.08] pb-5 space-y-2">
        <HeadingTag
          id="heading-genres"
          className={`font-display font-bold tracking-tight text-white ${
            asPage ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-3xl'
          }`}
        >
          Jelajahi Genre
        </HeadingTag>
        <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-[#9EA4B4]">
          Temukan komik berdasarkan genre favoritmu dan jelajahi cerita yang sesuai dengan seleramu.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs sm:text-sm text-[#A1A6B5]">
          <span className="font-mono-num text-zinc-200">{genres.length} genre</span>
          {typeof totalComics === 'number' && totalComics >= 0 && (
            <>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="font-mono-num text-zinc-200">{totalComics} komik</span>
            </>
          )}
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span>{allGroups.length} kelompok tematik</span>
        </div>
      </div>

      {/* 2. COMPACT POPULAR GENRES */}
      {popularGenres.length > 0 && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <SubHeadingTag className="font-display text-lg sm:text-xl font-bold text-white">
                Genre Populer
              </SubHeadingTag>
              <p className="mt-0.5 text-xs sm:text-sm text-[#9EA4B4]">
                Kategori dengan jumlah komik publik terbanyak saat ini.
              </p>
            </div>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-1.5 snap-x snap-mandatory -mx-4 px-4 sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:gap-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {popularGenres.map((genre, index) => {
              const Icon = getGenreIcon(genre.slug, genre.name);
              const gradientFallback = POPULAR_GRADIENTS[index % POPULAR_GRADIENTS.length];
              const rankLabel = String(index + 1).padStart(2, '0');
              const countValue = genre.mangaCount ?? 0;

              return (
                <a
                  key={genre.id}
                  href={buildExploreUrl(genre.slug)}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(buildExploreUrl(genre.slug));
                  }}
                  className={`group relative flex h-[120px] sm:h-[132px] w-[72vw] max-w-[260px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-xl border border-white/[0.1] bg-gradient-to-br ${gradientFallback} p-4 sm:w-auto sm:max-w-none transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#E11D48]/60 hover:shadow-lg hover:shadow-black/45 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0C10]`}
                >
                  {genre.featuredCoverUrl && (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                      <CoverImage
                        src={genre.featuredCoverUrl}
                        alt={
                          genre.featuredTitle
                            ? `Ilustrasi komik ${genre.featuredTitle} pada genre ${genre.name}`
                            : `Ilustrasi genre ${genre.name}`
                        }
                        loading="lazy"
                        decoding="async"
                        showFallbackTitle={false}
                        iconClassName="h-7 w-7 text-white/25"
                        fallbackClassName={`flex h-full w-full items-center justify-center bg-gradient-to-br ${gradientFallback}`}
                        className="h-full w-full object-cover object-center opacity-70 transition-transform duration-300 ease-out group-hover:scale-105 group-hover:opacity-80"
                      />
                    </div>
                  )}

                  {/* Contrast scrim ensuring crisp text readability over artwork */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/65 to-[#0B0C10]/25"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0C10]/60 via-transparent to-transparent"
                  />

                  <div className="relative z-10 flex items-center justify-between">
                    <span className="font-mono-num text-[11px] font-medium tracking-wider text-white/70">
                      {rankLabel}
                    </span>
                    <Icon
                      className="h-4 w-4 text-zinc-200/80 transition-colors duration-200 group-hover:text-white"
                      aria-hidden="true"
                    />
                  </div>

                  <div className="relative z-10 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block truncate font-display text-base sm:text-lg font-bold leading-tight text-white">
                        {genre.name}
                      </span>
                      <span className="mt-0.5 block font-mono-num text-xs text-zinc-300">
                        {countValue} komik
                      </span>
                    </div>
                    <ArrowUpRight
                      className="h-4 w-4 shrink-0 text-zinc-300 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#E11D48]"
                      aria-hidden="true"
                    />
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. ALL GENRES — GROUPED ACCORDION EXPLORER */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <SubHeadingTag className="font-display text-lg sm:text-xl font-bold text-white">
                Semua Genre
              </SubHeadingTag>
              <span className="font-mono-num text-xs text-[#9EA4B4]">
                {isSearching
                  ? `${filteredGenres.length} dari ${genres.length} genre`
                  : `${genres.length} genre`}
              </span>
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-[#9EA4B4]">
              Pilih kelompok tema untuk melihat daftar genre yang tersedia.
            </p>
          </div>

          {/* Search Genre inside All Genres section */}
          <div className="w-full sm:w-72 lg:w-80 shrink-0">
            <label htmlFor="genre-search-input" className="sr-only">
              Cari genre komik
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                id="genre-search-input"
                type="text"
                inputMode="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari nama genre..."
                aria-label="Cari nama genre"
                autoComplete="off"
                className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#13151C] pl-9 pr-9 text-sm text-white placeholder:text-zinc-500 transition-colors duration-200 focus:border-[#E11D48] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]/40"
              />
              {searchInput.length > 0 && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Hapus pencarian genre"
                  title="Hapus pencarian"
                  className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Accordion Panels or Empty State */}
        {visibleGroups.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] px-6 py-10 text-center space-y-3.5">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/[0.08] bg-[#0B0C10] text-zinc-400">
              <SearchX className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="font-display text-base font-semibold text-white">
                Genre tidak ditemukan
              </p>
              <p className="mx-auto max-w-sm text-sm text-[#9EA4B4]">
                {isSearching
                  ? `Tidak ada genre yang cocok dengan "${debouncedQuery}".`
                  : 'Belum ada genre yang terdaftar dalam katalog saat ini.'}
              </p>
            </div>
            {isSearching && (
              <button
                type="button"
                onClick={clearSearch}
                className="inline-flex items-center justify-center rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Hapus Pencarian
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 items-start">
            {visibleGroups.map((group) => {
              const GroupIcon = GROUP_ICON_MAP[group.id] ?? Folder;
              const isExpanded = isSearching || openGroups.has(group.id);
              const panelId = `genre-group-panel-${group.id}`;
              const headerId = `genre-group-header-${group.id}`;

              return (
                <div
                  key={group.id}
                  className={`rounded-xl border bg-[#13151C] transition-colors duration-200 ${
                    isExpanded
                      ? 'border-white/[0.14]'
                      : 'border-white/[0.08] hover:border-white/[0.14]'
                  }`}
                >
                  <button
                    id={headerId}
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => toggleGroup(group.id)}
                    className="group flex min-h-[60px] w-full items-center gap-3.5 rounded-xl px-4 py-3.5 sm:px-5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors duration-200 ${
                        isExpanded
                          ? 'border-[#E11D48]/35 bg-[#E11D48]/10 text-[#E11D48]'
                          : 'border-white/[0.07] bg-[#0B0C10]/70 text-[#A1A6B5] group-hover:text-white'
                      }`}
                    >
                      <GroupIcon className="h-4 w-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[15px] sm:text-base font-semibold text-white">
                        {group.title}
                      </span>
                      <span className="mt-0.5 block font-mono-num text-xs text-[#9EA4B4]">
                        {isSearching
                          ? `${group.genres.length} genre cocok`
                          : `${group.genres.length} genre`}
                      </span>
                    </div>

                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-white' : 'group-hover:text-zinc-200'
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {isExpanded && (
                    <ul
                      id={panelId}
                      role="region"
                      aria-labelledby={headerId}
                      className="border-t border-white/[0.06] py-1 divide-y divide-white/[0.04]"
                    >
                      {group.genres.map((genre) => {
                        const GenreIcon = getGenreIcon(genre.slug, genre.name);
                        const countValue = genre.mangaCount ?? 0;

                        return (
                          <li key={genre.id}>
                            <a
                              href={buildExploreUrl(genre.slug)}
                              onClick={(e) => {
                                e.preventDefault();
                                onNavigate(buildExploreUrl(genre.slug));
                              }}
                              className="group flex min-h-[46px] items-center gap-3 px-4 sm:px-5 py-2.5 text-sm transition-colors duration-150 hover:bg-white/[0.04] active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E11D48]"
                            >
                              <GenreIcon
                                className="h-4 w-4 shrink-0 text-zinc-400 transition-colors duration-150 group-hover:text-[#E11D48]"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 truncate font-medium text-zinc-100 group-hover:text-white">
                                {genre.name}
                              </span>
                              <span
                                className={`shrink-0 font-mono-num text-xs ${
                                  countValue > 0 ? 'text-[#9EA4B4]' : 'text-zinc-500'
                                }`}
                              >
                                {countValue} komik
                              </span>
                              <ChevronRight
                                className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-[#E11D48]"
                                aria-hidden="true"
                              />
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
