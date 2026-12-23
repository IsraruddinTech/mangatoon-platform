import { Router } from 'express';
import { count, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { activityLogs, users } from '../../db/schema.ts';
import {
  createRateLimiter,
  extractRequestToken,
  optionalAuth,
  passesCsrfCheck,
  requireAuth,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  hashPassword,
  safeEqualStrings,
  signSessionToken,
  verifyPassword,
} from '../../utils/crypto.ts';
import { isValidEmail, validatePassword } from '../../utils/validation.ts';

import type { Response } from 'express';
const router = Router();

const ADMIN_BOOTSTRAP_LOCK_KEY = 831947201;

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Terlalu banyak percobaan autentikasi. Silakan tunggu beberapa menit.',
});

const bootstrapLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Terlalu banyak percobaan aktivasi admin. Silakan tunggu beberapa menit.',
});

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `mt_session=${encodeURIComponent(token)}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    'mt_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned',
  );
}

function getPgErrorCode(error: unknown): string | undefined {
  return (
    (error as { code?: string; cause?: { code?: string } })?.code ||
    (error as { cause?: { code?: string } })?.cause?.code
  );
}

const SAFE_USER_SELECT = {
  id: users.id,
  uid: users.uid,
  name: users.name,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

router.get('/status', async (_req, res) => {
  try {
    const [{ value: adminCount }] = await db
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const hasAdmin = adminCount > 0;
    const envPasscode = (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim();
    // Passcode value is NEVER sent to client; once an admin exists, bootstrap is permanently closed
    res.json({
      hasAdmin,
      bootstrapAvailable: !hasAdmin,
      requiresPasscode: !hasAdmin && envPasscode.length > 0,
    });
  } catch (error) {
    console.error('Auth status check failed:', error);
    res.status(500).json({ error: 'Gagal memeriksa status autentikasi.' });
  }
});

router.post('/register', authLimiter, async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Nama lengkap harus antara 2 hingga 80 karakter.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Format alamat email tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      res.status(409).json({ error: 'Email sudah terdaftar. Silakan gunakan email lain atau login.' });
      return;
    }

    const passwordHash = await hashPassword(password);

    // Public registration ALWAYS assigns role 'USER' (client-supplied role is ignored)
    const [created] = await db
      .insert(users)
      .values({
        name,
        email,
        passwordHash,
        role: 'USER',
        isActive: true,
      })
      .returning(SAFE_USER_SELECT);

    if (!created) {
      res.status(500).json({ error: 'Gagal membuat akun pengguna.' });
      return;
    }

    const token = signSessionToken({
      sub: created.id,
      email: created.email,
      role: 'USER',
    });

    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: { ...created, role: 'USER' as const },
    });
  } catch (error) {
    if (getPgErrorCode(error) === '23505') {
      res.status(409).json({ error: 'Email sudah terdaftar. Silakan gunakan email lain atau login.' });
      return;
    }
    console.error('Register failed:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat mendaftarkan akun.' });
  }
});

router.post('/login', authLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Masukkan email dan password yang valid.' });
      return;
    }

    const [found] = await db
      .select({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!found || !found.passwordHash) {
      res.status(401).json({ error: 'Email atau password salah.' });
      return;
    }

    const valid = await verifyPassword(password, found.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Email atau password salah.' });
      return;
    }

    if (!found.isActive) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
      return;
    }

    const role = found.role === 'ADMIN' ? 'ADMIN' : 'USER';
    const token = signSessionToken({
      sub: found.id,
      email: found.email,
      role,
    });

    setSessionCookie(res, token);
    res.json({
      token,
      user: {
        id: found.id,
        uid: found.uid,
        name: found.name,
        email: found.email,
        role,
        isActive: found.isActive,
        createdAt: found.createdAt,
      },
    });
  } catch (error) {
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Gagal memproses login.' });
  }
});

// Strict single-use, race-safe initial admin bootstrap route.
// Automatically and permanently disabled once the first ADMIN account exists.
router.post('/admin-setup', bootstrapLimiter, async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Nama administrator harus antara 2 hingga 80 karakter.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Format email administrator tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }

    // Server-side-only passcode verification when configured
    const envPasscode = (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim();
    if (envPasscode.length > 0) {
      if (!passcode || !safeEqualStrings(passcode, envPasscode)) {
        res.status(403).json({ error: 'Passcode aktivasi administrator tidak valid.' });
        return;
      }
    }

    // Compute scrypt hash outside DB lock so transaction stays fast
    const passwordHash = await hashPassword(password);

    const outcome = await db.transaction(async (tx) => {
      // Serialize concurrent bootstrap attempts across connections/instances
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK_KEY})`);

      const [{ value: adminCount }] = await tx
        .select({ value: count() })
        .from(users)
        .where(eq(users.role, 'ADMIN'));

      if (adminCount > 0) {
        return {
          status: 403 as const,
          error: 'Akun administrator sudah aktif. Mekanisme bootstrap telah dinonaktifkan secara permanen.',
        };
      }

      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing) {
        return {
          status: 409 as const,
          error: 'Email sudah terdaftar sebagai akun lain. Gunakan email baru khusus administrator.',
        };
      }

      const [inserted] = await tx
        .insert(users)
        .values({
          name,
          email,
          passwordHash,
          role: 'ADMIN',
          isActive: true,
        })
        .returning(SAFE_USER_SELECT);

      if (!inserted) {
        return { status: 500 as const, error: 'Gagal menyiapkan akun administrator.' };
      }

      await tx.insert(activityLogs).values({
        actorId: inserted.id,
        actorName: inserted.name,
        action: 'SETUP',
        entityType: 'ADMIN',
        entityName: `Aktivasi akun administrator (${inserted.email})`,
      });

      return { status: 201 as const, adminUser: inserted };
    });

    if (outcome.status !== 201) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    const adminUser = outcome.adminUser;
    const token = signSessionToken({
      sub: adminUser.id,
      email: adminUser.email,
      role: 'ADMIN',
    });

    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: { ...adminUser, role: 'ADMIN' as const },
    });
  } catch (error) {
    if (getPgErrorCode(error) === '23505') {
      res.status(409).json({
        error: 'Email sudah terdaftar sebagai akun lain. Gunakan email baru khusus administrator.',
      });
      return;
    }
    console.error('Admin setup failed:', error);
    res.status(500).json({ error: 'Gagal menyelesaikan aktivasi administrator.' });
  }
});

router.post('/firebase-sync', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

router.get('/session', optionalAuth, async (req: AuthRequest, res) => {
  if (!req.authUser) {
    res.json({ user: null, token: null });
    return;
  }
  const user = req.authUser;
  const token = signSessionToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });
  res.json({ user, token });
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const token = signSessionToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });
  res.json({ user, token });
});

router.post('/logout', (req, res) => {
  const { viaCookie } = extractRequestToken(req);
  if (viaCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Permintaan logout ditolak oleh validasi keamanan CSRF.' });
    return;
  }
  clearSessionCookie(res);
  res.json({ message: 'Logout berhasil.' });
});

export default router;
