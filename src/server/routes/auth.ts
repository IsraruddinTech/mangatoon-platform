import { Router, type Request, type Response } from 'express';
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  passwordResetTokens,
  userSessions,
  users,
} from '../../db/schema.ts';
import {
  createRateLimiter,
  extractRequestToken,
  optionalAuth,
  passesCsrfCheck,
  requireAuth,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  SESSION_TTL_SECONDS,
  buildClearSessionCookie,
  buildSessionCookie,
  generateOpaqueToken,
  getAdminSetupToken,
  hashOpaqueToken,
  hashPassword,
  isSmtpConfigured,
  safeEqualStrings,
  verifyPassword,
} from '../../utils/crypto.ts';
import { isValidEmail, validatePassword } from '../../utils/validation.ts';
import { ADMIN_BOOTSTRAP_LOCK_KEY } from '../adminBootstrap.ts';

const router = Router();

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

const recoveryLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Terlalu banyak permintaan pemulihan password. Silakan tunggu beberapa menit.',
});

function setSessionCookie(res: Response, token: string): void {
  res.setHeader('Set-Cookie', buildSessionCookie(token));
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', buildClearSessionCookie());
}

function getPgErrorCode(error: unknown): string | undefined {
  return (
    (error as { code?: string; cause?: { code?: string } })?.code ||
    (error as { cause?: { code?: string } })?.cause?.code
  );
}

function sanitizeUserAgent(req: Request): string | null {
  const raw = req.headers['user-agent'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 250) : null;
}

const SAFE_USER_SELECT = {
  id: users.id,
  uid: users.uid,
  name: users.name,
  email: users.email,
  role: users.role,
  avatarUrl: users.avatarUrl,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

async function createDbSession(userId: number, req: Request): Promise<string> {
  const token = generateOpaqueToken();
  const tokenHash = hashOpaqueToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

  await db.insert(userSessions).values({
    userId,
    tokenHash,
    expiresAt,
    lastUsedAt: now,
    userAgent: sanitizeUserAgent(req),
  });

  return token;
}

router.get('/status', async (_req, res) => {
  try {
    const [{ value: adminCount }] = await db
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const hasAdmin = adminCount > 0;
    const setupToken = getAdminSetupToken();
    const smtpConfigured = isSmtpConfigured();
    // Setup token value is NEVER sent to client; once an admin exists, setup is permanently closed
    res.json({
      hasAdmin,
      bootstrapAvailable: !hasAdmin,
      requiresSetupToken: !hasAdmin && setupToken.length > 0,
      smtpConfigured,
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
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined;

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
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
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

    const token = await createDbSession(created.id, req);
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
        avatarUrl: users.avatarUrl,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // Always return the same generic error so email existence is not disclosed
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
    const token = await createDbSession(found.id, req);

    setSessionCookie(res, token);
    res.json({
      token,
      user: {
        id: found.id,
        uid: found.uid,
        name: found.name,
        email: found.email,
        role,
        avatarUrl: found.avatarUrl,
        isActive: found.isActive,
        createdAt: found.createdAt,
      },
    });
  } catch (error) {
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Gagal memproses login.' });
  }
});

// Strict single-use, race-safe initial admin setup route.
// Automatically and permanently disabled once the first ADMIN account exists.
router.post('/admin-setup', bootstrapLimiter, async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined;
    const setupToken =
      typeof req.body?.setupToken === 'string' ? req.body.setupToken.trim() : '';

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
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
      return;
    }

    // Server-side-only ADMIN_SETUP_TOKEN verification when configured
    const envSetupToken = getAdminSetupToken();
    if (envSetupToken.length > 0) {
      if (!setupToken || !safeEqualStrings(setupToken, envSetupToken)) {
        res.status(403).json({ error: 'Token setup administrator tidak valid.' });
        return;
      }
    }

    const passwordHash = await hashPassword(password);

    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK_KEY})`);

      const [{ value: adminCount }] = await tx
        .select({ value: count() })
        .from(users)
        .where(eq(users.role, 'ADMIN'));

      if (adminCount > 0) {
        return {
          status: 403 as const,
          error:
            'Akun administrator sudah aktif. Mekanisme setup awal telah dinonaktifkan secara permanen.',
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
    const token = await createDbSession(adminUser.id, req);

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

router.get('/session', optionalAuth, (req: AuthRequest, res) => {
  if (!req.authUser) {
    res.json({ user: null, token: null });
    return;
  }
  res.json({
    user: req.authUser,
    token: req.sessionToken ?? null,
  });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({
    user: req.authUser!,
    token: req.sessionToken ?? null,
  });
});

router.post('/change-password', requireAuth, authLimiter, async (req: AuthRequest, res) => {
  try {
    const authUser = req.authUser!;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!currentPassword) {
      res.status(400).json({ error: 'Password saat ini wajib diisi.' });
      return;
    }
    const pwdCheck = validatePassword(newPassword);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Password baru harus berbeda dari password saat ini.' });
      return;
    }

    const [row] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, authUser.id))
      .limit(1);

    if (!row || !row.passwordHash || !(await verifyPassword(currentPassword, row.passwordHash))) {
      res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    const nextHash = await hashPassword(newPassword);
    const now = new Date();
    const newToken = generateOpaqueToken();
    const newTokenHash = hashOpaqueToken(newToken);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: nextHash, updatedAt: now })
        .where(eq(users.id, authUser.id));

      // Revoke all previous sessions for security, then issue a fresh one for this device
      await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(and(eq(userSessions.userId, authUser.id), isNull(userSessions.revokedAt)));

      await tx.insert(userSessions).values({
        userId: authUser.id,
        tokenHash: newTokenHash,
        expiresAt,
        lastUsedAt: now,
        userAgent: sanitizeUserAgent(req),
      });
    });

    setSessionCookie(res, newToken);
    res.json({
      message: 'Password berhasil diperbarui. Sesi perangkat lain telah dikeluarkan.',
      token: newToken,
      user: authUser,
    });
  } catch (error) {
    console.error('Change password failed:', error);
    res.status(500).json({ error: 'Gagal mengubah password.' });
  }
});

router.post('/forgot-password', recoveryLimiter, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
    return;
  }

  // Never simulate or fake email delivery when SMTP is not configured
  if (!isSmtpConfigured()) {
    res.status(503).json({
      smtpConfigured: false,
      emailSent: false,
      error:
        'Layanan email pemulihan password (SMTP) belum dikonfigurasi pada server. Hubungi administrator untuk membantu reset password akun Anda.',
    });
    return;
  }

  // Even if SMTP variables are set, refuse to claim email was sent until an SMTP transport is wired
  res.status(501).json({
    smtpConfigured: true,
    emailSent: false,
    error:
      'Pengiriman email otomatis SMTP belum diaktifkan pada build ini. Hubungi administrator untuk reset password.',
  });
});

router.post('/reset-password', recoveryLimiter, async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!token || token.length < 16) {
      res.status(400).json({ error: 'Token reset password tidak valid.' });
      return;
    }
    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      res.status(400).json({ error: pwdCheck.message });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password tidak cocok.' });
      return;
    }

    const tokenHash = hashOpaqueToken(token);
    const nextHash = await hashPassword(password);
    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, now),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });

      if (!consumed) return false;

      await tx
        .update(users)
        .set({ passwordHash: nextHash, updatedAt: now })
        .where(eq(users.id, consumed.userId));

      await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(and(eq(userSessions.userId, consumed.userId), isNull(userSessions.revokedAt)));

      return true;
    });

    if (!updated) {
      res.status(400).json({ error: 'Token reset password tidak valid atau sudah kedaluwarsa.' });
      return;
    }

    clearSessionCookie(res);
    res.json({ message: 'Password berhasil diatur ulang. Silakan login dengan password baru Anda.' });
  } catch (error) {
    console.error('Reset password failed:', error);
    res.status(500).json({ error: 'Gagal mengatur ulang password.' });
  }
});

router.post('/logout', async (req, res) => {
  const { token, viaCookie } = extractRequestToken(req);
  if (viaCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Permintaan logout ditolak oleh validasi keamanan CSRF.' });
    return;
  }

  if (token) {
    try {
      const tokenHash = hashOpaqueToken(token);
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.tokenHash, tokenHash), isNull(userSessions.revokedAt)));
    } catch (error) {
      console.error('Session revocation during logout failed:', error);
    }
  }

  clearSessionCookie(res);
  res.json({ message: 'Logout berhasil.' });
});

export default router;
