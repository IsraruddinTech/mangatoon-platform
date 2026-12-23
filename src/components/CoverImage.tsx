import { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { resolveDisplayCoverUrl } from '../utils/coverUrl';

interface CoverImageProps {
  src: string | null | undefined;
  alt: string;
  title?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  decoding?: 'async' | 'sync' | 'auto';
  fetchPriority?: 'high' | 'low' | 'auto';
  showFallbackTitle?: boolean;
  iconClassName?: string;
  fallbackClassName?: string;
}

export function CoverImage({
  src,
  alt,
  title,
  className = 'h-full w-full object-contain',
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
  showFallbackTitle = true,
  iconClassName = 'h-8 w-8 text-zinc-500',
  fallbackClassName = 'flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C1F2B] to-[#0E1016] p-4 text-center',
}: CoverImageProps) {
  const resolvedSrc = resolveDisplayCoverUrl(src);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    resolvedSrc ? 'loading' : 'error',
  );

  // Reset status only when the resolved URL changes (never creates retry loops)
  useEffect(() => {
    if (!resolvedSrc) {
      setStatus('error');
      return;
    }

    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setStatus('loaded');
      } else {
        setStatus('error');
      }
    } else {
      setStatus('loading');
    }
  }, [resolvedSrc]);

  if (!resolvedSrc || status === 'error') {
    return (
      <div className={fallbackClassName} data-cover-fallback="true">
        <BookOpen className={iconClassName} aria-hidden="true" />
        {showFallbackTitle && title && (
          <span className="text-xs font-medium text-zinc-400 line-clamp-2">{title}</span>
        )}
      </div>
    );
  }

  return (
    <>
      {status === 'loading' && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#1B1F2C] via-[#151822] to-[#11141D]"
        />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth > 0) {
            setStatus('loaded');
          } else {
            setStatus('error');
          }
        }}
        onError={() => {
          setStatus('error');
        }}
        className={`${className} transition-opacity duration-200 ${
          status === 'loaded' ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </>
  );
}
