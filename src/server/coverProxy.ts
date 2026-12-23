import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { isValidMangaDexId } from '../utils/catalogMapper.ts';
import { isValidMangaDexCoverFileName } from '../utils/coverUrl.ts';
import { detectImageMimeFromMagicBytes } from '../utils/serverUpload.ts';
import { MAX_UPLOAD_BYTES } from '../utils/validation.ts';

const MANGADEX_UPLOADS_HOST = 'uploads.mangadex.org';
const PROXY_USER_AGENT = 'MangaToonCatalog/1.0 (+https://mangatoon.local)';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const CACHE_MAX_ENTRIES = 64;
const CACHE_MAX_BYTES = 24 * 1024 * 1024; // 24 MB bounded memory cache
const FETCH_TIMEOUT_MS = 12_000;

interface CachedImage {
  buffer: Buffer;
  contentType: string;
  etag: string;
  expiresAt: number;
}

const cache = new Map<string, CachedImage>();
let cachedBytes = 0;
const inFlight = new Map<string, Promise<CachedImage>>();

function evictExpired(): void {
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cachedBytes -= entry.buffer.length;
      cache.delete(key);
    }
  }
}

function getFromCache(key: string): CachedImage | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cachedBytes -= entry.buffer.length;
    cache.delete(key);
    return null;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function setInCache(key: string, entry: CachedImage): void {
  if (entry.buffer.length > MAX_UPLOAD_BYTES) return;
  evictExpired();

  const existing = cache.get(key);
  if (existing) {
    cachedBytes -= existing.buffer.length;
    cache.delete(key);
  }

  while (
    cache.size >= CACHE_MAX_ENTRIES ||
    cachedBytes + entry.buffer.length > CACHE_MAX_BYTES
  ) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    if (oldest) cachedBytes -= oldest.buffer.length;
    cache.delete(oldestKey);
  }

  cache.set(key, entry);
  cachedBytes += entry.buffer.length;
}

async function fetchSingleCover(mangaId: string, fileName: string): Promise<CachedImage> {
  const targetUrl = new URL(`https://${MANGADEX_UPLOADS_HOST}/covers/${mangaId}/${fileName}`);
  if (
    targetUrl.protocol !== 'https:' ||
    targetUrl.hostname !== MANGADEX_UPLOADS_HOST ||
    !targetUrl.pathname.startsWith(`/covers/${mangaId}/`)
  ) {
    throw Object.assign(new Error('URL cover tidak valid.'), { statusCode: 400 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': PROXY_USER_AGENT,
        Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      },
      redirect: 'error',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw Object.assign(new Error(`Upstream cover HTTP ${response.status}`), {
        statusCode: response.status === 404 ? 404 : 502,
      });
    }

    const upstreamContentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!upstreamContentType.startsWith('image/')) {
      throw Object.assign(new Error('Respons sumber bukan MIME tipe gambar.'), { statusCode: 502 });
    }

    const declaredLength = Number.parseInt(response.headers.get('content-length') || '0', 10);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
      throw Object.assign(new Error('Ukuran gambar cover melebihi batas.'), { statusCode: 502 });
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      throw Object.assign(new Error('Ukuran gambar cover tidak valid.'), { statusCode: 502 });
    }

    const detected = detectImageMimeFromMagicBytes(buffer);
    if (!detected) {
      throw Object.assign(new Error('Isi respons bukan berkas gambar valid.'), { statusCode: 502 });
    }

    const etag = `"${crypto.createHash('sha1').update(buffer).digest('hex')}"`;
    return {
      buffer,
      contentType: detected.mime,
      etag,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCoverWithOriginalFallback(
  mangaId: string,
  fileName: string,
): Promise<CachedImage> {
  try {
    return await fetchSingleCover(mangaId, fileName);
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    const isThumb = /\.(256|512)\.jpg$/i.test(fileName);
    if (status === 404 && isThumb) {
      const originalFileName = fileName.replace(/\.(256|512)\.jpg$/i, '');
      if (isValidMangaDexCoverFileName(originalFileName)) {
        return fetchSingleCover(mangaId, originalFileName);
      }
    }
    throw err;
  }
}

export async function handleMangaDexCoverProxy(req: Request, res: Response): Promise<void> {
  const mangaId = String(req.params['mangaId'] ?? '').trim();
  const fileName = String(req.params['fileName'] ?? '').trim();

  if (!isValidMangaDexId(mangaId) || !isValidMangaDexCoverFileName(fileName)) {
    res.status(400).json({ error: 'Parameter cover MangaDex tidak valid.' });
    return;
  }

  const cacheKey = `${mangaId}/${fileName}`;
  const cached = getFromCache(cacheKey);
  if (cached) {
    if (req.headers['if-none-match'] === cached.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Content-Length', String(cached.buffer.length));
    res.setHeader('ETag', cached.etag);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Cover-Cache', 'HIT');
    res.status(200).send(cached.buffer);
    return;
  }

  try {
    let pending = inFlight.get(cacheKey);
    if (!pending) {
      pending = fetchCoverWithOriginalFallback(mangaId, fileName).then((entry) => {
        setInCache(cacheKey, entry);
        return entry;
      });
      inFlight.set(cacheKey, pending);
      pending.finally(() => {
        inFlight.delete(cacheKey);
      });
    }

    const entry = await pending;
    if (req.headers['if-none-match'] === entry.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Content-Length', String(entry.buffer.length));
    res.setHeader('ETag', entry.etag);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Cover-Cache', 'MISS');
    res.status(200).send(entry.buffer);
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode || 502;
    const message = err instanceof Error ? err.message : 'Gagal memuat cover.';
    console.warn(`[MangaToon] Cover proxy failed for ${cacheKey}: ${message}`);
    res.status(statusCode === 404 ? 404 : 502).json({
      error: statusCode === 404 ? 'Cover tidak ditemukan.' : 'Gagal memuat cover dari sumber.',
    });
  }
}

export function getCoverProxyCacheStats() {
  evictExpired();
  return {
    entries: cache.size,
    bytes: cachedBytes,
    maxEntries: CACHE_MAX_ENTRIES,
    maxBytes: CACHE_MAX_BYTES,
  };
}
