import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ChapterPage, ChapterSummary } from '../types/comic';

interface ReaderPageProps {
  slug: string;
  chapterId: number;
  onNavigate: (path: string) => void;
}

interface ReaderData {
  manga: {
    id: number;
    title: string;
    slug: string;
    type: string;
    coverUrl: string | null;
    sourceProvider?: string | null;
    sourceUrl?: string | null;
    officialUrl?: string | null;
    attribution?: string | null;
  };
  chapter: ChapterSummary;
  pages: ChapterPage[];
  prevChapter: ChapterSummary | null;
  nextChapter: ChapterSummary | null;
  allChapters: ChapterSummary[];
}

type WidthMode = 'compact' | 'standard' | 'wide';

function ReaderPageImage({ page }: { page: ChapterPage }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);

  const src =
    retryKey > 0
      ? `${page.imageUrl}${page.imageUrl.includes('?') ? '&' : '?'}retry=${retryKey}`
      : page.imageUrl;

  return (
    <figure className="relative w-full bg-[#11131A] overflow-hidden">
      {status === 'loading' && (
        <div
          aria-label={`Memuat halaman ${page.pageNumber}`}
          className="flex min-h-[420px] w-full flex-col items-center justify-center gap-3 bg-[#12151E] text-zinc-400 animate-pulse"
        >
          <span className="font-mono-num text-xs">Memuat Halaman {page.pageNumber}...</span>
        </div>
      )}

      {status === 'error' ? (
        <div className="flex min-h-[320px] w-full flex-col items-center justify-center gap-3 border border-rose-500/30 bg-[#151721] p-6 text-center">
          <AlertTriangle className="h-7 w-7 text-rose-400" aria-hidden="true" />
          <p className="text-sm font-medium text-white">
            Gambar halaman {page.pageNumber} gagal dimuat
          </p>
          <p className="text-xs text-zinc-400">
            Periksa koneksi internet Anda atau coba muat ulang gambar ini.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatus('loading');
              setRetryKey((k) => k + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Muat Ulang Halaman
          </button>
        </div>
      ) : (
        <img
          key={retryKey}
          src={src}
          alt={page.caption || `Halaman ${page.pageNumber}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
          className={`block w-full h-auto select-none ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0 absolute inset-0'
          } transition-opacity duration-200`}
        />
      )}
    </figure>
  );
}

export function ReaderPage({ slug, chapterId, onNavigate }: ReaderPageProps) {
  const [data, setData] = useState<ReaderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [widthMode, setWidthMode] = useState<WidthMode>('standard');

  const loadChapter = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ReaderData>(
        `/api/mangas/${encodeURIComponent(slug)}/chapters/${chapterId}`,
      );
      setData(res);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat chapter komik.');
    } finally {
      setLoading(false);
    }
  }, [slug, chapterId]);

  useEffect(() => {
    loadChapter();
  }, [loadChapter]);

  const widthClass =
    widthMode === 'compact'
      ? 'max-w-2xl'
      : widthMode === 'wide'
        ? 'max-w-5xl'
        : 'max-w-3xl';

  if (loading) {
    return (
      <div className="min-h-screen bg-[#08090D]">
        <div className="h-14 border-b border-white/[0.08] bg-[#0D0F15]" />
        <div className="mx-auto max-w-3xl px-4 py-10 space-y-4">
          <div className="h-[520px] w-full animate-pulse rounded bg-[#141720]" />
          <div className="h-[520px] w-full animate-pulse rounded bg-[#141720]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen bg-[#08090D] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-xl border border-white/[0.08] bg-[#13151C] p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-white">Chapter Tidak Tersedia</h1>
          <p className="text-sm text-[#9EA4B4]">{error ?? 'Data chapter gagal dimuat.'}</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={loadChapter}
              className="rounded-lg bg-[#E11D48] px-4 py-2 text-sm font-semibold text-white"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/comic/${slug}`)}
              className="rounded-lg border border-white/15 px-4 py-2 text-sm text-zinc-200"
            >
              Kembali ke Detail
            </button>
          </div>
        </div>
      </main>
    );
  }

  const { manga, chapter, pages, prevChapter, nextChapter, allChapters } = data;

  return (
    <div className="min-h-screen bg-[#07080B] text-[#F4F4F6]">
      {/* Sticky Reader Toolbar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0C0E14]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(`/comic/${manga.slug}`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#151822] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:text-white hover:border-white/25 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Detail Komik
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {manga.title}
              </h1>
              <p className="text-xs text-[#9EA4B4] truncate font-mono-num">
                Chapter {chapter.chapterNumber}: {chapter.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {/* Chapter Dropdown */}
            <label htmlFor="reader-chapter-select" className="sr-only">
              Pilih chapter
            </label>
            <select
              id="reader-chapter-select"
              value={chapter.id}
              onChange={(e) => onNavigate(`/read/${manga.slug}/${e.target.value}`)}
              className="rounded-lg border border-white/[0.12] bg-[#151822] px-3 py-1.5 text-xs font-medium text-white focus:border-[#E11D48] focus:outline-none max-w-[200px]"
            >
              {allChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Ch. {ch.chapterNumber} — {ch.title}
                </option>
              ))}
            </select>

            {/* Width Mode Toggle (Desktop) */}
            <div
              className="hidden md:inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#11131B] p-0.5"
              role="group"
              aria-label="Mode lebar baca"
            >
              {(
                [
                  { id: 'compact', label: 'Ringkas' },
                  { id: 'standard', label: 'Standar' },
                  { id: 'wide', label: 'Lebar' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setWidthMode(m.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    widthMode === m.id
                      ? 'bg-[#E11D48] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Quick Prev / Next */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!prevChapter}
                onClick={() => prevChapter && onNavigate(`/read/${manga.slug}/${prevChapter.id}`)}
                aria-label="Chapter sebelumnya"
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#151822] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E2230] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Prev</span>
              </button>
              <button
                type="button"
                disabled={!nextChapter}
                onClick={() => nextChapter && onNavigate(`/read/${manga.slug}/${nextChapter.id}`)}
                aria-label="Chapter berikutnya"
                className="inline-flex items-center gap-1 rounded-lg bg-[#E11D48] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Vertical Comic Strip Canvas */}
      <main className={`mx-auto ${widthClass} px-0 sm:px-4 py-6`}>
        {pages.length === 0 ? (
          <div className="mx-4 rounded-xl border border-white/[0.08] bg-[#13151C] p-10 text-center space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              {chapter.readMode === 'external'
                ? 'Chapter Tersedia di Sumber Resmi'
                : 'Belum ada halaman pada chapter ini'}
            </h2>
            <p className="text-sm text-[#9EA4B4] max-w-lg mx-auto">
              {chapter.attribution ||
                'Demi mematuhi hak cipta, halaman chapter ini tidak disalin ulang oleh MangaToon. Silakan baca langsung melalui tautan resmi.'}
            </p>
            {(chapter.externalUrl || manga.officialUrl || manga.sourceUrl) && (
              <div className="pt-1">
                <a
                  href={chapter.externalUrl || manga.officialUrl || manga.sourceUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#E11D48] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BE123C] transition-colors"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Buka Chapter di Sumber Resmi
                </a>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-testid="reader-pages-list">
            {pages.map((page) => (
              <ReaderPageImage key={page.id} page={page} />
            ))}
          </div>
        )}

        {(chapter.attribution || manga.attribution) && pages.length > 0 && (
          <div className="mt-6 mx-4 sm:mx-0 rounded-lg border border-white/[0.08] bg-[#11131B] px-4 py-3 text-xs text-[#9EA4B4] flex flex-wrap items-center justify-between gap-2">
            <span>{chapter.attribution || manga.attribution}</span>
            {manga.sourceUrl && (
              <a
                href={manga.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#E11D48] hover:text-rose-400 underline underline-offset-4"
              >
                Sumber Lisensi
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        {/* Bottom Chapter Navigation */}
        <nav
          aria-label="Navigasi akhir chapter"
          className="mt-8 mx-4 sm:mx-0 rounded-xl border border-white/[0.08] bg-[#11131B] p-5 flex flex-col sm:flex-row items-center justify-between gap-4"
        >
          <div className="text-center sm:text-left">
            <p className="text-xs text-zinc-400 font-mono-num">
              Selesai membaca Chapter {chapter.chapterNumber} ({pages.length} halaman)
            </p>
            <p className="text-sm font-semibold text-white mt-0.5">{chapter.title}</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={!prevChapter}
              onClick={() => prevChapter && onNavigate(`/read/${manga.slug}/${prevChapter.id}`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#171A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F2433] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Chapter Sebelumnya
            </button>

            <button
              type="button"
              onClick={() => onNavigate(`/comic/${manga.slug}`)}
              className="rounded-lg border border-white/[0.12] bg-[#171A24] px-4 py-2 text-xs font-semibold text-zinc-200 hover:text-white whitespace-nowrap"
            >
              Daftar Chapter
            </button>

            <button
              type="button"
              disabled={!nextChapter}
              onClick={() => nextChapter && onNavigate(`/read/${manga.slug}/${nextChapter.id}`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
            >
              Chapter Berikutnya
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Kembali ke atas"
              className="inline-flex items-center justify-center rounded-lg border border-white/[0.12] bg-[#171A24] p-2 text-zinc-300 hover:text-white"
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </nav>
      </main>
    </div>
  );
}
