const MANGADEX_COVER_REGEX =
  /^https:\/\/uploads\.mangadex\.org\/covers\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:jpg|jpeg|png|webp)(?:\.(?:256|512)\.jpg)?)$/i;

export const MANGADEX_COVER_PROXY_PREFIX = '/api/images/mangadex-cover';

export interface ParsedMangaDexCover {
  mangaId: string;
  fileName: string;
  proxyUrl: string;
  originalUrl: string;
}

export function isValidMangaDexCoverFileName(fileName: string): boolean {
  if (typeof fileName !== 'string') return false;
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.length > 200 || trimmed.includes('..') || trimmed.includes('/')) {
    return false;
  }
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:jpg|jpeg|png|webp)(?:\.(?:256|512)\.jpg)?$/i.test(
    trimmed,
  );
}

export function parseMangaDexCoverUrl(url: string | null | undefined): ParsedMangaDexCover | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  const match = MANGADEX_COVER_REGEX.exec(trimmed);
  if (!match) return null;
  const mangaId = match[1];
  const fileName = match[2];
  if (!mangaId || !fileName || !isValidMangaDexCoverFileName(fileName)) return null;
  return {
    mangaId,
    fileName,
    proxyUrl: `${MANGADEX_COVER_PROXY_PREFIX}/${mangaId}/${fileName}`,
    originalUrl: `https://uploads.mangadex.org/covers/${mangaId}/${fileName}`,
  };
}

/**
 * Resolves a cover URL for browser <img> rendering.
 * Routes MangaDex CDN cover URLs through the strict, cached server proxy
 * because uploads.mangadex.org blocks third-party browser User-Agents with HTTP 403.
 * Database records continue storing the canonical MangaDex HTTPS cover URL.
 */
export function resolveDisplayCoverUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const parsedMd = parseMangaDexCoverUrl(trimmed);
  if (parsedMd) {
    return parsedMd.proxyUrl;
  }

  return trimmed;
}

/**
 * Resolves a full-resolution cover URL for large hero banners.
 * Strips MangaDex `.256.jpg` / `.512.jpg` thumbnail suffixes so the proxy serves
 * the exact same artwork at native resolution without upscaling blur.
 */
export function resolveOriginalCoverUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const parsedMd = parseMangaDexCoverUrl(trimmed);
  if (parsedMd) {
    const originalFileName = parsedMd.fileName.replace(/\.(?:256|512)\.jpg$/i, '');
    if (isValidMangaDexCoverFileName(originalFileName)) {
      return `${MANGADEX_COVER_PROXY_PREFIX}/${parsedMd.mangaId}/${originalFileName}`;
    }
    return parsedMd.proxyUrl;
  }

  return trimmed;
}
