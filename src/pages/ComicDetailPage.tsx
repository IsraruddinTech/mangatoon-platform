import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Calendar,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { ComicCard } from '../components/ComicCard';
import { ComicReviewsSection } from '../components/ComicReviewsSection';
import { CoverImage } from '../components/CoverImage';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import type { ChapterSummary, Comic } from '../types/comic';
import { formatCompactNumber } from '../utils/validation';

interface ComicDetailPageProps {
  slug: string;
  onNavigate: (path: string) => void;
}

interface DetailResponse {
  manga: Comic;
  chapters: ChapterSummary[];
  isBookmarked: boolean;
  relatedComics?: Comic[];
  sameAuthorComics?: Comic[];
}

function formatDateID(dateStr: string): string {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatProviderLabel(provider: string | null | undefined): string {
  if (provider === 'mangadex') return 'MangaDex API';
  if (provider === 'smithsonian_cc0') return 'Smithsonian Libraries (CC0 Public Domain)';
  if (provider === 'demo_seed') return 'Arsip Demo MangaToon';
  return 'Kurasi Editorial MangaToon';
}

export function ComicDetailPage({ slug, onNavigate }: ComicDetailPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DetailResponse>(`/api/mangas/${encodeURIComponent(slug)}`);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail komik.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail, user?.id]);

  const handleToggleBookmark = async () => {
    if (!detail) return;
    if (!user) {
      showToast('Silakan masuk terlebih dahulu untuk menyimpan komik ke bookmark.', 'info');
      onNavigate('/auth');
      return;
    }

    setBookmarkBusy(true);
    try {
      if (detail.isBookmarked) {
        await apiRequest(`/api/bookmarks/${detail.manga.id}`, { method: 'DELETE' });
        setDetail((prev) => (prev ? { ...prev, isBookmarked: false } : prev));
        showToast(`"${detail.manga.title}" dihapus dari My Library.`, 'info');
      } else {
        await apiRequest(`/api/bookmarks/${detail.manga.id}`, { method: 'POST' });
        setDetail((prev) => (prev ? { ...prev, isBookmarked: true } : prev));
        showToast(`"${detail.manga.title}" disimpan ke My Library.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui bookmark.', 'error');
    } finally {
      setBookmarkBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-4 lg:col-span-3">
            <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-[#141720]" />
          </div>
          <div className="md:col-span-8 lg:col-span-9 space-y-4">
            <div className="h-9 w-2/3 animate-pulse rounded bg-[#141720]" />
            <div className="h-5 w-1/3 animate-pulse rounded bg-[#141720]" />
            <div className="h-28 w-full animate-pulse rounded bg-[#141720]" />
          </div>
        </div>
      </main>
    );
  }

  if (error || !detail) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 text-center">
        <div className="mx-auto max-w-md rounded-xl border border-white/[0.08] bg-[#13151C] p-8 space-y-4">
          <h1 className="font-display text-xl font-bold text-white">Komik Tidak Ditemukan</h1>
          <p className="text-sm text-[#9EA4B4]">{error ?? 'Data komik tidak tersedia.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('/explore')}
            className="rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C]"
          >
            Kembali ke Explore
          </button>
        </div>
      </main>
    );
  }

  const { manga, chapters, isBookmarked, relatedComics = [], sameAuthorComics = [] } = detail;
  const readableChapters = chapters.filter(
    (c) => c.readMode !== 'external' && (c.pageCount ?? 0) > 0,
  );
  const firstReadable =
    readableChapters.length > 0 ? readableChapters[readableChapters.length - 1] : null;
  const latestReadable = readableChapters.length > 0 ? readableChapters[0] : null;
  const primaryExternalUrl = manga.officialUrl || manga.sourceUrl || null;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-12">
      <div>
        <button
          type="button"
          onClick={() => onNavigate('/explore')}
          className="inline-flex items-center gap-2 text-sm text-[#A1A6B5] hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Kembali ke Explore
        </button>
      </div>

      {/* Main Detail Grid */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left: Cover */}
        <div className="md:col-span-4 lg:col-span-3 md:sticky md:top-24 space-y-3">
          <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/[0.1] bg-[#0E1017]">
            <CoverImage
              src={manga.coverUrl}
              alt={`Sampul komik ${manga.title}`}
              title={manga.title}
              loading="eager"
              decoding="async"
              fetchPriority="high"
              iconClassName="h-10 w-10 text-zinc-500"
              fallbackClassName="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center bg-[#151822]"
              className="h-full w-full object-contain object-center"
            />
          </div>
          {(manga.coverAttribution || manga.sourceProvider) && (
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              {manga.coverAttribution
                ? manga.coverAttribution
                : `Sumber cover: ${
                    manga.coverSourceUrl?.includes('viz.com')
                      ? 'VIZ Media (Official Vol. 1)'
                      : formatProviderLabel(manga.sourceProvider)
                  }`}
            </p>
          )}
        </div>

        {/* Right: Metadata, Actions, Synopsis */}
        <div className="md:col-span-8 lg:col-span-9 space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#A1A6B5]">
              <span className="text-[#E11D48] font-semibold">{manga.type}</span>
              {manga.countryOfOrigin && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{manga.countryOfOrigin}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{manga.status}</span>
              {manga.publicationYear && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{manga.publicationYear}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono-num text-white">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                {manga.rating.toFixed(1)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono-num">
                <Eye className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                {formatCompactNumber(manga.viewsCount)} pembaca
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
              {manga.title}
            </h1>

            {manga.alternativeTitle && (
              <p className="text-sm text-[#9EA4B4]">Judul Alternatif: {manga.alternativeTitle}</p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            {firstReadable ? (
              <button
                type="button"
                onClick={() => onNavigate(`/read/${manga.slug}/${firstReadable.id}`)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-3 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Start Reading (Ch. {firstReadable.chapterNumber})
              </button>
            ) : primaryExternalUrl ? (
              <a
                href={primaryExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-3 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                {manga.officialUrl ? 'Baca di Sumber Resmi' : 'Lihat di MangaDex'}
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-800 px-5 py-3 text-sm font-semibold text-zinc-400 cursor-not-allowed"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Belum Ada Chapter
              </button>
            )}

            {latestReadable && latestReadable.id !== firstReadable?.id && (
              <button
                type="button"
                onClick={() => onNavigate(`/read/${manga.slug}/${latestReadable.id}`)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#151822] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1D2130] transition-colors whitespace-nowrap shrink-0"
              >
                Chapter Terbaru (Ch. {latestReadable.chapterNumber})
              </button>
            )}

            {manga.sourceUrl && manga.sourceUrl !== primaryExternalUrl && (
              <a
                href={manga.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#151822] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1D2130] transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
                Halaman Sumber
              </a>
            )}

            <button
              type="button"
              disabled={bookmarkBusy}
              onClick={handleToggleBookmark}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                isBookmarked
                  ? 'border-[#E11D48]/60 bg-[#E11D48]/15 text-rose-200 hover:bg-[#E11D48]/25'
                  : 'border-white/15 bg-[#151822] text-white hover:bg-[#1D2130]'
              }`}
            >
              {isBookmarked ? (
                <>
                  <BookmarkCheck className="h-4 w-4 text-[#E11D48]" aria-hidden="true" />
                  Tersimpan di Bookmark
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                  Add to Bookmark
                </>
              )}
            </button>
          </div>

          {/* Complete Info Grid (NULL values shown honestly as "—") */}
          <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 border-y border-white/[0.08] py-5 text-sm">
            <div>
              <dt className="text-xs text-zinc-500">Author</dt>
              <dd className="mt-1 font-medium text-white">{manga.author || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Artist</dt>
              <dd className="mt-1 font-medium text-white">{manga.artist || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Negara Asal</dt>
              <dd className="mt-1 font-medium text-white">{manga.countryOfOrigin || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Tahun Rilis</dt>
              <dd className="mt-1 font-medium font-mono-num text-white">
                {manga.publicationYear ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Status</dt>
              <dd className="mt-1 font-medium text-white">{manga.status}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Referensi Chapter</dt>
              <dd className="mt-1 font-medium font-mono-num text-white">{chapters.length} chapter</dd>
            </div>
          </dl>

          {/* Genres */}
          {manga.genres.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xs font-semibold text-zinc-400">Genre</h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                {manga.genres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onNavigate(`/explore?genre=${encodeURIComponent(g.slug)}`)}
                    className="text-zinc-200 underline decoration-white/25 underline-offset-4 hover:text-[#E11D48] hover:decoration-[#E11D48] transition-colors"
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Synopsis */}
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-white">Sinopsis</h2>
            <p className="text-[15px] leading-relaxed text-[#C4C8D4] max-w-3xl whitespace-pre-line">
              {manga.synopsis || 'Sinopsis resmi belum tersedia dari sumber katalog.'}
            </p>
          </div>

          {/* Source Attribution & Licensing Notice */}
          {(manga.attribution || manga.sourceUrl) && (
            <div className="rounded-lg border border-white/[0.08] bg-[#11131B] px-4 py-3.5 text-xs text-[#9EA4B4] flex items-start gap-3">
              <ShieldCheck className="h-4 w-4 text-zinc-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium text-zinc-300">
                  Sumber Data: {formatProviderLabel(manga.sourceProvider)}
                </p>
                {manga.attribution && <p className="leading-relaxed">{manga.attribution}</p>}
                {manga.sourceUrl && (
                  <a
                    href={manga.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#E11D48] hover:text-rose-400 underline underline-offset-4"
                  >
                    Verifikasi sumber rujukan
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Chapter List */}
      <section aria-labelledby="heading-chapters" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
          <div>
            <h2 id="heading-chapters" className="font-display text-2xl font-bold text-white">
              Daftar Chapter
            </h2>
            {readableChapters.length === 0 && chapters.length > 0 && (
              <p className="mt-1 text-xs text-[#9EA4B4]">
                Demi menghormati hak cipta penerbit, tautan chapter berikut diarahkan langsung ke
                platform baca resmi atau sumber rujukan terverifikasi.
              </p>
            )}
          </div>
          <span className="text-sm text-[#9EA4B4] font-mono-num">
            {chapters.length} chapter terdaftar
          </span>
        </div>

        {chapters.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#13151C] p-10 text-center space-y-4">
            <p className="text-sm text-[#9EA4B4] max-w-xl mx-auto">
              Halaman chapter untuk judul ini hanya tersedia melalui penerbit resmi dan tidak
              didistribusikan ulang oleh MangaToon.
            </p>
            {primaryExternalUrl && (
              <a
                href={primaryExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Baca di Sumber Resmi
              </a>
            )}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#13151C] overflow-hidden">
            {chapters.map((chapter) => {
              const isExternal = chapter.readMode === 'external' || (chapter.pageCount ?? 0) === 0;
              if (isExternal && chapter.externalUrl) {
                return (
                  <a
                    key={chapter.id}
                    href={chapter.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 hover:bg-[#191D28] transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0">
                      <span className="font-mono-num text-sm font-semibold text-[#E11D48] whitespace-nowrap shrink-0">
                        {chapter.volume ? `Vol. ${chapter.volume} · ` : ''}Ch. {chapter.chapterNumber}
                      </span>
                      <span className="text-sm font-medium text-white group-hover:text-rose-200 transition-colors truncate">
                        {chapter.title}
                      </span>
                      {chapter.scanlationGroup && (
                        <span className="text-xs text-zinc-400 truncate">
                          · {chapter.scanlationGroup}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-4 text-xs text-[#9EA4B4] font-mono-num shrink-0">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                        {formatDateID(chapter.publishedAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-sans font-medium text-zinc-200 group-hover:text-[#E11D48]">
                        Sumber Resmi
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </a>
                );
              }

              return (
                <a
                  key={chapter.id}
                  href={`/read/${manga.slug}/${chapter.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/read/${manga.slug}/${chapter.id}`);
                  }}
                  className="group flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 hover:bg-[#191D28] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-num text-sm font-semibold text-[#E11D48] whitespace-nowrap shrink-0">
                      {chapter.volume ? `Vol. ${chapter.volume} · ` : ''}Ch. {chapter.chapterNumber}
                    </span>
                    <span className="text-sm font-medium text-white group-hover:text-rose-200 transition-colors truncate">
                      {chapter.title}
                    </span>
                    {chapter.scanlationGroup && (
                      <span className="text-xs text-zinc-400 truncate">
                        · {chapter.scanlationGroup}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-4 text-xs text-[#9EA4B4] font-mono-num shrink-0">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                      {chapter.pageCount ?? 0} hal
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                      {formatDateID(chapter.publishedAt)}
                    </span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>

      {/* Community Ratings & Reviews */}
      <ComicReviewsSection slug={manga.slug} onNavigate={onNavigate} />

      {/* Same Author Comics */}
      {sameAuthorComics.length > 0 && (
        <section aria-labelledby="heading-same-author" className="space-y-5">
          <div className="border-b border-white/[0.08] pb-3.5">
            <h2 id="heading-same-author" className="font-display text-2xl font-bold text-white">
              Komik Lain dari {manga.author}
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {sameAuthorComics.map((comic) => (
              <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}

      {/* Related Comics */}
      {relatedComics.length > 0 && (
        <section aria-labelledby="heading-related" className="space-y-5">
          <div className="border-b border-white/[0.08] pb-3.5">
            <h2 id="heading-related" className="font-display text-2xl font-bold text-white">
              Komik Terkait
            </h2>
            <p className="mt-1 text-sm text-[#9EA4B4]">
              Rekomendasi serupa berdasarkan genre dan tipe komik.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {relatedComics.map((comic) => (
              <ComicCard key={comic.id} comic={comic} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
