import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { hashOpaqueToken } from '../utils/crypto.ts';

export interface SafeAuthUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  avatarUrl?: string | null;
  isActive: boolean;
  createdAt: Date;
}

export interface AuthRequest extends Request {
  authUser?: SafeAuthUser;
  sessionToken?: string;
  sessionTokenHash?: string;
}

const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

async function resolveUserFromToken(
  token: string,
): Promise<{ user: SafeAuthUser; tokenHash: string } | null> {
  if (!token || token.length < 16 || token.length > 512) return null;

  const tokenHash = hashOpaqueToken(token);
  const now = new Date();

  const [row] = await db
    .select({
      sessionId: userSessions.id,
      lastUsedAt: userSessions.lastUsedAt,
      id: users.id,
      uid: users.uid,
      name: users.name,
      email: users.email,
      role: users.role,
      avatarUrl: users.avatarUrl,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row || !row.isActive) return null;

  // Throttle lastUsedAt updates to avoid extra write traffic on every request
  if (now.getTime() - row.lastUsedAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
    db.update(userSessions)
      .set({ lastUsedAt: now })
      .where(eq(userSessions.id, row.sessionId))
      .catch(() => {
        // Non-fatal telemetry update
      });
  }

  return {
    tokenHash,
    user: {
      id: row.id,
      uid: row.uid,
      name: row.name,
      email: row.email,
      role: row.role === 'ADMIN' ? 'ADMIN' : 'USER',
      avatarUrl: row.avatarUrl,
      isActive: row.isActive,
      createdAt: row.createdAt,
    },
  };
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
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
      const resolved = await resolveUserFromToken(token);
      if (resolved) {
        req.authUser = resolved.user;
        req.sessionToken = token;
        req.sessionTokenHash = resolved.tokenHash;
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
    const resolved = await resolveUserFromToken(token);
    if (!resolved) {
      res.status(401).json({ error: 'Sesi tidak valid, kedaluwarsa, atau akun dinonaktifkan.' });
      return;
    }
    req.authUser = resolved.user;
    req.sessionToken = token;
    req.sessionTokenHash = resolved.tokenHash;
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
