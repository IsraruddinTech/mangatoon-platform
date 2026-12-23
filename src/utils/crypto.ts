import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const PASSWORD_RESET_TTL_SECONDS = 60 * 30; // 30 minutes

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  if (expected.length === 0) return false;
  const derived = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Generates a cryptographically strong opaque token (256 bits of entropy).
 * Only the SHA-256 hash of this token should ever be persisted in the database.
 */
export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Deterministically hashes an opaque session or password-reset token with SHA-256
 * before database lookup or storage so plaintext tokens are never stored at rest.
 */
export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function safeEqualStrings(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function getAdminSetupToken(
  env: Record<string, string | undefined> = process.env,
): string {
  return (env['ADMIN_SETUP_TOKEN'] || '').trim();
}

export function isSmtpConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const host = (env['SMTP_HOST'] || '').trim();
  const user = (env['SMTP_USER'] || '').trim();
  const pass = (env['SMTP_PASS'] || '').trim();
  const from = (env['SMTP_FROM'] || '').trim();
  return Boolean(host && user && pass && from);
}

/**
 * Uses SameSite=Lax on Vercel / production (same-origin first-party deployment),
 * while retaining SameSite=None; Partitioned in cross-origin dev preview iframes.
 */
export function buildSessionCookie(
  token: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const isVercelOrProd =
    (env['VERCEL'] || '').trim() === '1' ||
    (env['NODE_ENV'] || '').trim().toLowerCase() === 'production';
  const sameSitePart = isVercelOrProd ? 'SameSite=Lax' : 'SameSite=None; Partitioned';
  return `mt_session=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; ${sameSitePart}`;
}

export function buildClearSessionCookie(
  env: Record<string, string | undefined> = process.env,
): string {
  const isVercelOrProd =
    (env['VERCEL'] || '').trim() === '1' ||
    (env['NODE_ENV'] || '').trim().toLowerCase() === 'production';
  const sameSitePart = isVercelOrProd ? 'SameSite=Lax' : 'SameSite=None; Partitioned';
  return `mt_session=; Path=/; Max-Age=0; HttpOnly; Secure; ${sameSitePart}`;
}
