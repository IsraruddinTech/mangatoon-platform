export const COMIC_TYPES = ['Manga', 'Manhwa', 'Manhua'] as const;
export type ComicType = (typeof COMIC_TYPES)[number];

export const COMIC_STATUSES = ['Ongoing', 'Completed', 'Hiatus', 'Cancelled'] as const;
export type ComicStatus = (typeof COMIC_STATUSES)[number];

export const IMPORT_STATUSES = [
  'APPROVED',
  'PENDING_REVIEW',
  'NEEDS_REVIEW',
  'REJECTED',
  'TAKEDOWN',
] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function isValidEmail(email: string): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validatePassword(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string') {
    return { valid: false, message: 'Password wajib diisi.' };
  }
  if (password.length < 8) {
    return { valid: false, message: 'Password minimal 8 karakter.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password maksimal 128 karakter.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, message: 'Password harus mengandung huruf dan angka.' };
  }
  return { valid: true };
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'item';
}

export function isValidComicType(value: unknown): value is ComicType {
  return typeof value === 'string' && (COMIC_TYPES as readonly string[]).includes(value);
}

export function isValidComicStatus(value: unknown): value is ComicStatus {
  return typeof value === 'string' && (COMIC_STATUSES as readonly string[]).includes(value);
}

export function isValidImportStatus(value: unknown): value is ImportStatus {
  return typeof value === 'string' && (IMPORT_STATUSES as readonly string[]).includes(value);
}

export function isSafeExternalUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeImageUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/demo-pages/') ||
    trimmed.startsWith('/api/images/mangadex-cover/')
  ) {
    return !trimmed.includes('..');
  }
  return isSafeExternalUrl(trimmed);
}

export function normalizePageOrder(
  items: Array<{ id: number; pageNumber: number }>,
  orderedIds: number[],
): Array<{ id: number; pageNumber: number }> {
  const map = new Map<number, { id: number; pageNumber: number }>();
  for (const item of items) {
    map.set(item.id, item);
  }
  const seen = new Set<number>();
  const result: Array<{ id: number; pageNumber: number }> = [];
  for (const id of orderedIds) {
    if (map.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push({ id, pageNumber: result.length + 1 });
    }
  }
  const remaining = items
    .filter((i) => !seen.has(i.id))
    .sort((a, b) => a.pageNumber - b.pageNumber);
  for (const item of remaining) {
    result.push({ id: item.id, pageNumber: result.length + 1 });
  }
  return result;
}

export function validateStrictPageReorder(
  currentPages: Array<{ id: number; pageNumber: number }>,
  rawPageIds: unknown,
): { valid: true; normalized: Array<{ id: number; pageNumber: number }> } | { valid: false; error: string } {
  if (!Array.isArray(rawPageIds) || rawPageIds.length === 0) {
    return { valid: false, error: 'Daftar urutan halaman wajib berupa array ID yang tidak kosong.' };
  }
  if (currentPages.length === 0) {
    return { valid: false, error: 'Chapter ini belum memiliki halaman untuk diurutkan.' };
  }

  const validIds = new Set(currentPages.map((p) => p.id));
  const seen = new Set<number>();
  const normalized: Array<{ id: number; pageNumber: number }> = [];

  for (const raw of rawPageIds) {
    const id = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
    if (!Number.isInteger(id) || id <= 0) {
      return { valid: false, error: 'Terdapat ID halaman tidak valid dalam urutan.' };
    }
    if (!validIds.has(id)) {
      return { valid: false, error: 'Terdapat ID halaman yang bukan milik chapter ini.' };
    }
    if (seen.has(id)) {
      return { valid: false, error: 'Daftar urutan halaman mengandung ID duplikat.' };
    }
    seen.add(id);
    normalized.push({ id, pageNumber: normalized.length + 1 });
  }

  if (seen.size !== currentPages.length) {
    return { valid: false, error: 'Daftar urutan harus mencakup seluruh halaman pada chapter ini.' };
  }

  return { valid: true, normalized };
}

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}
