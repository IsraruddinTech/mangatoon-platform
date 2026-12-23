export function clampRatingScore(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 5) {
    return null;
  }
  return num;
}

export function sanitizePlainText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') return '';
  // Strip ASCII control characters except newlines/tabs, trim excessive blank lines
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

export function validateReviewContent(content: unknown): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const cleaned = sanitizePlainText(content, 2000);
  if (cleaned.length < 10) {
    return { valid: false, value: cleaned, error: 'Review minimal 10 karakter.' };
  }
  if (cleaned.length > 2000) {
    return { valid: false, value: cleaned, error: 'Review maksimal 2000 karakter.' };
  }
  return { valid: true, value: cleaned };
}

export function normalizeScrollPercent(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, Math.round(num * 10) / 10));
}

export function normalizePageNumber(value: unknown): number {
  const num = Number.parseInt(String(value ?? '1'), 10);
  if (!Number.isInteger(num) || num < 1) return 1;
  return Math.min(num, 10000);
}

export function isSafeInternalPath(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return trimmed.slice(0, 300);
  }
  return null;
}

export interface RatingSummary {
  average: number | null;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function computeRatingSummary(scores: number[]): RatingSummary {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let sum = 0;
  let count = 0;
  for (const raw of scores) {
    const score = clampRatingScore(raw);
    if (score !== null) {
      distribution[score as 1 | 2 | 3 | 4 | 5] += 1;
      sum += score;
      count += 1;
    }
  }
  return {
    average: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
    count,
    distribution,
  };
}

export interface RecommendableComic {
  id: number;
  author?: string | null;
  rating: number;
  viewsCount: number;
  genres: Array<{ id: number; slug: string }>;
}

export function rankPersonalizedComics<T extends RecommendableComic>(params: {
  catalog: T[];
  preferredGenreIds: number[];
  interactedMangaIds: number[];
  interactedGenreWeights: Map<number, number>;
  interactedAuthors: Set<string>;
  limit?: number;
}): Array<T & { recommendationReason: string }> {
  const {
    catalog,
    preferredGenreIds,
    interactedMangaIds,
    interactedGenreWeights,
    interactedAuthors,
    limit = 6,
  } = params;

  const prefSet = new Set(preferredGenreIds);
  const excludedSet = new Set(interactedMangaIds);

  const scored = catalog
    .filter((c) => !excludedSet.has(c.id))
    .map((comic) => {
      let score = 0;
      let matchedPreferred = 0;
      let matchedHistory = 0;
      for (const g of comic.genres) {
        if (prefSet.has(g.id)) {
          score += 5;
          matchedPreferred += 1;
        }
        const weight = interactedGenreWeights.get(g.id) ?? 0;
        if (weight > 0) {
          score += Math.min(weight * 2, 6);
          matchedHistory += 1;
        }
      }
      const authorKey = (comic.author ?? '').trim().toLowerCase();
      const matchedAuthor = Boolean(authorKey && interactedAuthors.has(authorKey));
      if (matchedAuthor) score += 7;

      // Mild popularity tie-breaker only when there is already a real match
      if (score > 0) {
        score += comic.rating * 0.2;
      }

      let reason = '';
      if (matchedAuthor) {
        reason = 'Dari author yang sama';
      } else if (matchedPreferred > 0 && matchedHistory > 0) {
        reason = 'Sesuai genre favorit & riwayat bacaan';
      } else if (matchedPreferred > 0) {
        reason = 'Sesuai genre favorit Anda';
      } else if (matchedHistory > 0) {
        reason = 'Genre serupa dengan bacaan Anda';
      }

      return { comic, score, reason };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.comic.viewsCount - a.comic.viewsCount)
    .slice(0, limit);

  return scored.map((s) => ({ ...s.comic, recommendationReason: s.reason }));
}

export function isValidNotificationType(
  value: unknown,
): value is 'SYSTEM' | 'CHAPTER_UPDATE' | 'BOOKMARK_UPDATE' | 'REVIEW_MODERATION' {
  return (
    value === 'SYSTEM' ||
    value === 'CHAPTER_UPDATE' ||
    value === 'BOOKMARK_UPDATE' ||
    value === 'REVIEW_MODERATION'
  );
}
