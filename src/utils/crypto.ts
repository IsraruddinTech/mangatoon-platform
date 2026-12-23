import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

const MIN_SESSION_SECRET_LENGTH = 32;

export interface SessionSecretResolution {
  secret: string;
  configured: boolean;
  persistent: boolean;
  meetsMinEntropy: boolean;
}

export function resolveSessionSecret(
  env: Record<string, string | undefined> = process.env,
): SessionSecretResolution {
  const isProd = env['NODE_ENV'] === 'production';
  const envSecret = (env['SESSION_SECRET'] || '').trim();

  if (envSecret.length > 0) {
    const meetsMinEntropy = envSecret.length >= MIN_SESSION_SECRET_LENGTH;
    if (isProd && !meetsMinEntropy) {
      throw new Error(
        `[MangaToon] FATAL: SESSION_SECRET pada mode production harus memiliki minimal ${MIN_SESSION_SECRET_LENGTH} karakter acak.`,
      );
    }
    return {
      secret: envSecret,
      configured: true,
      persistent: true,
      meetsMinEntropy,
    };
  }

  if (isProd) {
    throw new Error(
      '[MangaToon] FATAL: SESSION_SECRET wajib dikonfigurasi di environment secrets pada mode production (fallback acak dinonaktifkan).',
    );
  }

  return {
    secret: crypto.randomBytes(32).toString('hex'),
    configured: false,
    persistent: false,
    meetsMinEntropy: true,
  };
}

const ACTIVE_SESSION_CONFIG = resolveSessionSecret(process.env);
const SESSION_SECRET: string = ACTIVE_SESSION_CONFIG.secret;

export function getSessionSecretStatus(): Omit<SessionSecretResolution, 'secret'> {
  return {
    configured: ACTIVE_SESSION_CONFIG.configured,
    persistent: ACTIVE_SESSION_CONFIG.persistent,
    meetsMinEntropy: ACTIVE_SESSION_CONFIG.meetsMinEntropy,
  };
}

const TOKEN_PREFIX = 'mt1';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionTokenPayload {
  sub: number;
  email: string;
  role: 'USER' | 'ADMIN';
  exp: number;
}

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
  const derived = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');
  return `${TOKEN_PREFIX}.${encodedPayload}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const [, encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as SessionTokenPayload;
    if (
      typeof parsed.sub !== 'number' ||
      typeof parsed.email !== 'string' ||
      (parsed.role !== 'USER' && parsed.role !== 'ADMIN') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function safeEqualStrings(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}
