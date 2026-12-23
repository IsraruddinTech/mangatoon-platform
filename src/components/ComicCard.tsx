import { useState } from 'react';
import { BookOpen, Star } from 'lucide-react';
import type { Comic } from '../types/comic';

interface ComicCardProps {
  comic: Comic;
  onNavigate: (path: string) => void;
  showLatestChapter?: boolean;
}

export function ComicCard({ comic, onNavigate, showLatestChapter = false }: ComicCardProps) {
  const [imgError, setImgError] = useState(false);

  const genrePreview = comic.genres
    .slice(0, 2)
    .map((g) => g.name)
    .join(' / ');

  return (
    <article className="group flex flex-col">
      <a
        href={`/comic/${comic.slug}`}
        onClick={(e) => {
          e.preventDefault();
          onNavigate(`/comic/${comic.slug}`);
        }}
        className="flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48] rounded-lg"
      >
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-[#151822] border border-white/[0.08] transition-transform duration-200 ease-out group-hover:-translate-y-1">
          {!imgError && comic.coverUrl ? (
            <img
              src={comic.coverUrl}
              alt={`Sampul komik ${comic.title}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover scale-[1.05] transition-transform duration-300 ease-out group-hover:scale-[1.09]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C1F2B] to-[#0E1016] p-4 text-center">
              <BookOpen className="h-8 w-8 text-zinc-500" aria-hidden="true" />
              <span className="text-xs font-medium text-zinc-400 line-clamp-2">{comic.title}</span>
            </div>
          )}

          {/* Subtle bottom gradient for rating legibility */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs text-white/95">
            <span className="font-medium tracking-wide">{comic.type}</span>
            <span className="inline-flex items-center gap-1 font-mono-num font-medium">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              {comic.rating.toFixed(1)}
            </span>
          </div>
        </div>

        <div className="pt-3 flex flex-col gap-1">
          <h3 className="text-[15px] font-semibold leading-snug text-[#F4F4F6] group-hover:text-white transition-colors line-clamp-1">
            {comic.title}
          </h3>

          <div className="flex items-center gap-1.5 text-xs text-[#9EA4B4] truncate">
            <span>{comic.status}</span>
            {genrePreview && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{genrePreview}</span>
              </>
            )}
          </div>

          {showLatestChapter && comic.latestChapter && (
            <p className="text-xs text-[#E11D48] font-medium font-mono-num mt-0.5 truncate">
              Ch. {comic.latestChapter.chapterNumber} · {comic.latestChapter.title}
            </p>
          )}
        </div>
      </a>
    </article>
  );
}
