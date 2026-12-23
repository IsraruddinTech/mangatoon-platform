import path from 'node:path';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_IMAGE_EXTENSIONS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function isAllowedUploadFile(mimetype: string, originalname: string): boolean {
  const normalizedMime = (mimetype || '').trim().toLowerCase();
  const ext = path.extname(originalname || '').trim().toLowerCase();
  return ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime) && Boolean(ALLOWED_IMAGE_EXTENSIONS[ext]);
}

export function getSafeUploadContentType(filename: string): string | null {
  const ext = path.extname(filename || '').trim().toLowerCase();
  return ALLOWED_IMAGE_EXTENSIONS[ext] ?? null;
}

export function detectImageMimeFromMagicBytes(
  buffer: Buffer,
): { mime: string; ext: string } | null {
  if (!buffer || buffer.length < 12) return null;
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { mime: 'image/gif', ext: '.gif' };
  }
  return null;
}

export function resolveSafeUploadPath(baseDir: string, filename: string): string | null {
  const sanitized = path.basename(filename);
  if (!sanitized || sanitized !== filename || sanitized.includes('..')) {
    return null;
  }
  if (!getSafeUploadContentType(sanitized)) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedPath = path.resolve(resolvedBase, sanitized);
  if (!resolvedPath.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedPath;
}
