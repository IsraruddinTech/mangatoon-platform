import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../utils/crypto.ts';

export interface SafeAuthUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  isActive: boolean;
  createdAt: Date;
}

export interface AuthRequest extends Request {
  authUser?: SafeAuthUser;
}

const SAFE_USER_COLUMNS = {
  id: users.id,
  uid: users.uid,
  name: users.name,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

async function resolveUserFromToken(token: string): Promise<SafeAuthUser | null> {
  // 1. Check MangaToon HMAC session token
  const session = verifySessionToken(token);
  if (session) {
    const [row] = await db
      .select(SAFE_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, session.sub))
      .limit(1);
    if (!row || !row.isActive) return null;
    return {
      ...row,
      role: row.role === 'ADMIN' ? 'ADMIN' : 'USER',
    };
  }

  // 2. Fallback to Firebase Auth ID Token cryptographic verification
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email ?? '').trim().toLowerCase();
    // Require cryptographically verified email before trusting or linking identity
    if (!email || decoded.email_verified !== true) return null;
    const displayName = (decoded.name || email.split('@')[0] || 'Pembaca').slice(0, 80);

    // Look up by uid first, then by verified email
    const [byUid] = await db
      .select(SAFE_USER_COLUMNS)
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    if (byUid) {
      if (!byUid.isActive) return null;
      return { ...byUid, role: byUid.role === 'ADMIN' ? 'ADMIN' : 'USER' };
    }

    const [byEmail] = await db
      .select(SAFE_USER_COLUMNS)
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (byEmail) {
      if (!byEmail.isActive) return null;
      // Preserve existing role without auto-escalating via Google Sign-In
      const [updated] = await db
        .update(users)
        .set({ uid: decoded.uid, updatedAt: new Date() })
        .where(eq(users.id, byEmail.id))
        .returning(SAFE_USER_COLUMNS);
      if (!updated) return null;
      return { ...updated, role: updated.role === 'ADMIN' ? 'ADMIN' : 'USER' };
    }

    // Google Sign-In ALWAYS creates new accounts as regular USER (never auto-ADMIN)
    const [created] = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        name: displayName,
        email,
        role: 'USER',
        isActive: true,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { uid: decoded.uid, updatedAt: new Date() },
      })
      .returning(SAFE_USER_COLUMNS);

    if (!created || !created.isActive) return null;
    return { ...created, role: created.role === 'ADMIN' ? 'ADMIN' : 'USER' };
  } catch {
    return null;
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Prune expired buckets periodically to keep memory bounded
    if (hits.size > 500) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }

    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }

    current.count += 1;
    next();
  };
}

function parseSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === 'mt_session') {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractRequestToken(req: Request): { token: string | null; viaCookie: boolean } {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return { token, viaCookie: false };
  }
  const cookieToken = parseSessionCookie(req.headers.cookie);
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function passesCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const { token } = extractRequestToken(req);
  if (token) {
    try {
      const user = await resolveUserFromToken(token);
      if (user) {
        req.authUser = user;
      }
    } catch (err) {
      console.error('Optional auth lookup error:', err);
    }
  }
  next();
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const { token, viaCookie } = extractRequestToken(req);
  if (!token) {
    res.status(401).json({ error: 'Silakan login terlebih dahulu untuk mengakses fitur ini.' });
    return;
  }

  if (viaCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Permintaan ditolak oleh validasi keamanan CSRF.' });
    return;
  }

  try {
    const user = await resolveUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid, kedaluwarsa, atau akun dinonaktifkan.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Gagal memverifikasi sesi autentikasi.' });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Akses ditolak. Hanya administrator yang dapat mengakses halaman ini.' });
    return;
  }
  next();
}
