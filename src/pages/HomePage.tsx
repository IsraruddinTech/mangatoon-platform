import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Clock, Eye, Star } from 'lucide-react';
import { ComicCard } from '../components/ComicCard';
import { CoverImage } from '../components/CoverImage';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { Comic, Genre, ReadingHistoryItem, ReadingProgressItem } from '../types/comic';
import { resolveOriginalCoverUrl } from '../utils/coverUrl';
import { formatCompactNumber } from '../utils/validation';

interface HomeData {
  featured: Comic | null;
  trending: Comic[];
  popular: Comic[];
  latestUpdates: Comic[];
  recentlyAdded?: Comic[];
  recommended: Comic[];
  continueReading?: ReadingProgressItem[];
  recentlyRead?: ReadingHistoryItem[];
  personalized?: Comic[];
  genres: Genre[];
}

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { user } = useAuth();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHome = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<HomeData>('/api/home');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat beranda.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHome();
  }, [loadHome, user?.id]);

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-14">
        <div className="h-[440px] w-full animate-pulse rounded-xl bg-[#141720] border border-white/[0.06]" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[2/3] w-full animate-pulse rounded-lg bg-[#141720]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-[#141720]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-[#141720]" />
            </div>
          ))}
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 text-center">
        <div className="mx-auto max-w-md rounded-xl border border-white/[0.08] bg-[#13151C] p-8 space-y-4">
          <h1 className="font-display text-xl font-semibold text-white">Gagal Memuat Data</h1>
          <p className="text-sm text-[#A1A6B5]">{error ?? 'Terjadi kendala saat menghubungi server.'}</p>
          <button
            type="button"
            onClick={loadHome}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors"
          >
            Coba Lagi
          </button>
        </div>
      </main>
    );
  }

  const hero = data.featured;
  const continueReading = data.continueReading ?? [];
  const recentlyRead = data.recentlyRead ?? [];
  const personalized = data.personalized ?? [];
  const recentlyAdded = data.recentlyAdded ?? [];

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-16">
      {/* HERO FEATURED COMIC */}
      {hero && (
        <section
          aria-label="Komik Unggulan"
          className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151C]"
        >
          <div className="relative min-h-[420px] lg:min-h-[460px] flex items-end">
            {(hero.bannerUrl || hero.coverUrl) && (
              <CoverImage
                src={resolveOriginalCoverUrl(hero.bannerUrl || hero.coverUrl)}
                alt={`Ilustrasi unggulan ${hero.title}`}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                showFallbackTitle={false}
                className="absolute inset-0 h-full w-full object-cover object-center"
                fallbackClassName="absolute inset-0 bg-gradient-to-br from-[#1C1F2B] to-[#0E1016]"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/75 to-[#0B0C10]/45 md:via-[#0B0C10]/68 md:to-[#0B0C10]/10" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/85 via-[#0B0C10]/20 to-[#0B0C10]/30 md:from-[#0B0C10]/75 md:via-transparent md:to-[#0B0C10]/10" />

            <div className="relative z-10 w-full max-w-2xl p-6 sm:p-10 lg:p-12 space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-200">
                <span className="text-[#E11D48] font-semibold">Komik Pilihan Redaksi</span>
                <span aria-hidden="true">·</span>
                <span>{hero.type}</span>
                {hero.countryOfOrigin && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{hero.countryOfOrigin}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{hero.status}</span>
                {hero.publicationYear && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{hero.publicationYear}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-num text-white">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                  {hero.rating.toFixed(1)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-num">
                  <Eye className="h-3.5 w-3.5 text-zinc-300" aria-hidden="true" />
                  {formatCompactNumber(hero.viewsCount)} pembaca
                </span>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.1]">
                {hero.title}
              </h1>

              {hero.synopsis && (
                <p className="text-sm sm:text-base leading-relaxed text-zinc-200 line-clamp-3 max-w-xl">
                  {hero.synopsis}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                {hero.author && <span>Karya {hero.author}</span>}
                {hero.genres.length > 0 && (
                  <>
                    {hero.author && <span aria-hidden="true">·</span>}
                    <span>{hero.genres.map((g) => g.name).join(' / ')}</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    hero.latestChapter && hero.latestChapter.readMode === 'reader'
                      ? onNavigate(`/read/${hero.slug}/${hero.latestChapter.id}`)
                      : onNavigate(`/comic/${hero.slug}`)
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-3 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap shrink-0"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  Mulai Membaca
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(`/comic/${hero.slug}`)}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] px-5 py-3 text-sm font-semibold text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                >
                  Lihat Detail
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* CONTINUE READING (AUTH-AWARE) */}
      {user && continueReading.length > 0 && (
        <section aria-labelledby="heading-continue" className="space-y-5">
          <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
            <div>
              <h2 id="heading-continue" className="font-display text-2xl font-bold text-white">
                Lanjutkan Membaca
              </h2>
              <p className="mt-1 text-sm text-[#9EA4B4]">
                Lanjutkan langsung dari posisi terakhir yang tersimpan di akun Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/library?tab=continue')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
            >
              Lihat di Library
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {continueReading.map((item) => (
              <article
                key={item.id}
                className="flex gap-3.5 rounded-xl border border-white/[0.08] bg-[#13151C] p-3.5 hover:border-[#E11D48]/50 transition-colors"
              >
                <a
                  href={`/comic/${item.manga.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/comic/${item.manga.slug}`);
                  }}
                  className="w-16 shrink-0 overflow-hidden rounded-lg bg-[#0E1017] aspect-[2/3]"
                >
                  <CoverImage
                    src={item.manga.coverUrl}
                    alt={`Sampul ${item.manga.title}`}
                    title={item.manga.title}
                    loading="lazy"
                    decoding="async"
                    showFallbackTitle={false}
                    iconClassName="h-5 w-5 text-zinc-500"
                    className="h-full w-full object-contain object-center"
                  />
                </a>
                <div className="flex flex-1 flex-col justify-between min-w-0">
                  <div>
                    <a
                      href={`/comic/${item.manga.slug}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(`/comic/${item.manga.slug}`);
                      }}
                      className="block font-display text-sm font-bold text-white hover:text-[#E11D48] truncate"
                    >
                      {item.manga.title}
                    </a>
                    <p className="mt-0.5 text-xs text-zinc-400 font-mono-num truncate">
                      Ch. {item.chapter.chapterNumber} · Hal. {item.pageNumber}
                    </p>
                  </div>
                  <div className="space-y-2 mt-2">
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-[#E11D48] rounded-full"
                        style={{ width: `${Math.min(100, Math.max(4, item.scrollPercent))}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(`/read/${item.manga.slug}/${item.chapterId}?resume=1`)
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E11D48] hover:text-rose-400"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Lanjutkan ({Math.round(item.scrollPercent)}%)
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* PERSONALIZED RECOMMENDATIONS (AUTH-AWARE) */}
      {user && personalized.length > 0 && (
        <section aria-labelledby="heading-personalized" className="space-y-6">
          <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
            <div>
              <h2 id="heading-personalized" className="font-display text-2xl font-bold text-white">
                Rekomendasi Untuk Anda
              </h2>
              <p className="mt-1 text-sm text-[#9EA4B4]">
                Dipilih berdasarkan genre favorit, bookmark, dan riwayat bacaan Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/library?tab=genres')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
            >
              Atur Genre
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {personalized.map((comic) => (
              <div key={comic.id} className="space-y-1.5">
                <ComicCard comic={comic} onNavigate={onNavigate} />
                {comic.recommendationReason && (
                  <p className="text-[11px] text-zinc-400 line-clamp-1">
                    {comic.recommendationReason}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TRENDING COMICS */}
      <section aria-labelledby="heading-trending" className="space-y-6">
        <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
          <div>
            <h2 id="heading-trending" className="font-display text-2xl font-bold text-white">
              Trending Comics
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Komik dengan performa rating dan pembaca tertinggi pekan ini.
            </p>
          </div>
          <a
            href="/explore?sort=popular"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/explore?sort=popular');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
          >
            Lihat semua
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {data.trending.map((comic) => (
            <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
          ))}
        </div>
      </section>

      {/* RECENTLY ADDED */}
      {recentlyAdded.length > 0 && (
        <section aria-labelledby="heading-recently-added" className="space-y-6">
          <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
            <div>
              <h2 id="heading-recently-added" className="font-display text-2xl font-bold text-white">
                Baru Ditambahkan
              </h2>
              <p className="mt-1 text-sm text-[#9EA4B4]">
                Judul terbaru yang baru masuk ke katalog MangaToon.
              </p>
            </div>
            <a
              href="/explore?sort=latest"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/explore?sort=latest');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
            >
              Lihat katalog
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {recentlyAdded.map((comic) => (
              <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}

      {/* LATEST UPDATES */}
      <section aria-labelledby="heading-latest" className="space-y-6">
        <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
          <div>
            <h2 id="heading-latest" className="font-display text-2xl font-bold text-white">
              Latest Updates
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Chapter terbaru yang baru saja diterbitkan dari katalog kami.
            </p>
          </div>
          <a
            href="/explore?sort=latest"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/explore?sort=latest');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
          >
            Semua update
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {data.latestUpdates.map((comic) => (
            <ComicCard
              key={comic.id}
              comic={comic}
              onNavigate={onNavigate}
              showLatestChapter
            />
          ))}
        </div>
      </section>

      {/* RECENTLY READ (AUTH-AWARE) */}
      {user && recentlyRead.length > 0 && (
        <section aria-labelledby="heading-recently-read" className="space-y-5">
          <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
            <div>
              <h2 id="heading-recently-read" className="font-display text-2xl font-bold text-white">
                Terakhir Dibaca
              </h2>
              <p className="mt-1 text-sm text-[#9EA4B4]">
                Akses cepat ke riwayat bacaan terbaru Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/library?tab=history')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
            >
              Semua riwayat
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {recentlyRead.slice(0, 4).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onNavigate(`/read/${entry.manga.slug}/${entry.chapterId}`)}
                className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#13151C] p-3 text-left hover:border-white/20 transition-colors"
              >
                <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-[#0E1017]">
                  <CoverImage
                    src={entry.manga.coverUrl}
                    alt={`Sampul ${entry.manga.title}`}
                    title={entry.manga.title}
                    loading="lazy"
                    decoding="async"
                    showFallbackTitle={false}
                    iconClassName="h-4 w-4 text-zinc-500"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{entry.manga.title}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400 font-mono-num">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    Ch. {entry.chapter.chapterNumber}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* POPULAR COMICS */}
      <section aria-labelledby="heading-popular" className="space-y-6">
        <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
          <div>
            <h2 id="heading-popular" className="font-display text-2xl font-bold text-white">
              Popular Comics
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Serial favorit pembaca lintas Manga, Manhwa, dan Manhua.
            </p>
          </div>
          <a
            href="/explore?sort=popular"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/explore?sort=popular');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
          >
            Jelajahi populer
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {data.popular.map((comic) => (
            <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
          ))}
        </div>
      </section>

      {/* RECOMMENDED COMICS */}
      <section aria-labelledby="heading-recommended" className="space-y-6">
        <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3.5">
          <div>
            <h2 id="heading-recommended" className="font-display text-2xl font-bold text-white">
              Recommended Comics
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Rekomendasi kurasi editorial dengan alur cerita dan ilustrasi terbaik.
            </p>
          </div>
          <a
            href="/explore?sort=rating"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/explore?sort=rating');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#E11D48] hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
          >
            Rating tertinggi
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {data.recommended.map((comic) => (
            <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
          ))}
        </div>
      </section>

      {/* GENRE DIRECTORY */}
      <section id="genres" aria-labelledby="heading-genres" className="space-y-6 scroll-mt-24">
        <div className="border-b border-white/[0.08] pb-3.5">
          <h2 id="heading-genres" className="font-display text-2xl font-bold text-white">
            Daftar Genre Komik
          </h2>
          <p className="mt-1 text-sm text-[#9EA4B4]">
            Pilih genre favorit untuk menyaring seluruh koleksi di halaman Explore.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
          {data.genres.map((genre) => (
            <button
              key={genre.id}
              type="button"
              onClick={() => onNavigate(`/explore?genre=${encodeURIComponent(genre.slug)}`)}
              className="group flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#13151C] p-4 text-left hover:border-[#E11D48]/60 hover:bg-[#171A24] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]"
            >
              <span className="text-sm font-semibold text-white group-hover:text-[#E11D48] transition-colors">
                {genre.name}
              </span>
              <span className="mt-2 text-xs text-[#9EA4B4] font-mono-num">
                {genre.mangaCount ?? 0} judul
              </span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
