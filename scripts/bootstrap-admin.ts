#!/usr/bin/env tsx
/**
 * Safe, idempotent, race-safe initial Super Admin (role: ADMIN) bootstrap CLI.
 *
 * Usage:
 *   npx tsx scripts/bootstrap-admin.ts --dry-run
 *   npx tsx scripts/bootstrap-admin.ts --apply
 *
 * Required environment variables:
 *   - DATABASE_URL           (Neon PostgreSQL pooled or direct connection)
 *   - SUPER_ADMIN_EMAIL      (Email for the initial ADMIN account)
 *   - SUPER_ADMIN_PASSWORD   (Strong password: >= 8 chars, letters + numbers)
 *   - SUPER_ADMIN_NAME       (Optional display name, default: "Super Admin")
 *
 * Security:
 *   - No hardcoded credentials.
 *   - Never prints passwords, hashes, or DATABASE_URL.
 *   - Reuses the exact same `scrypt` hashPassword() used by login & register.
 *   - Uses PostgreSQL `pg_advisory_xact_lock` to prevent race conditions.
 *   - Refuses to promote existing USER accounts or create a second ADMIN account.
 */
import 'dotenv/config';
import { count, eq, sql } from 'drizzle-orm';
import {
  ADMIN_BOOTSTRAP_LOCK_KEY,
  validateAdminBootstrapEnv,
} from '../src/server/adminBootstrap.ts';
import { hashPassword } from '../src/utils/crypto.ts';
import { resolveDatabaseUrl } from '../src/utils/dbGuard.ts';

const args = new Set(process.argv.slice(2));
const shouldApply = args.has('--apply');
const isDryRun = !shouldApply || args.has('--dry-run');

async function main() {
  const modeLabel = isDryRun ? 'DRY-RUN' : 'APPLY';
  console.log(`[BOOTSTRAP-ADMIN] Mode: ${modeLabel}`);

  const envCheck = validateAdminBootstrapEnv(process.env);
  if (!envCheck.valid || !envCheck.sanitized || !envCheck.passwordForHashing) {
    console.error('[FAIL] Validasi environment variable bootstrap gagal:');
    for (const err of envCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(2);
  }

  const target = envCheck.sanitized;
  console.log(
    `[CHECK] Target account valid: email=${target.email}, name="${target.name}", role=${target.role} (password tidak ditampilkan)`,
  );

  const dbUrl = resolveDatabaseUrl(process.env);
  if (!dbUrl) {
    if (isDryRun) {
      console.warn(
        '[WARNING] DATABASE_URL belum tersedia. Validasi input selesai, pemeriksaan database dilewati (dry-run offline).',
      );
      console.log('[PASS] Dry-run validation selesai tanpa menulis ke database.');
      return;
    }
    console.error('[FAIL] DATABASE_URL wajib tersedia untuk mode --apply. Mock API tidak digunakan.');
    process.exit(2);
  }

  const { db, createPool } = await import('../src/db/index.ts');
  const { activityLogs, users } = await import('../src/db/schema.ts');
  const pool = createPool();

  try {
    await db.execute(sql`SELECT 1`);
    console.log('[PASS] Koneksi PostgreSQL berhasil (SELECT 1).');

    const [{ value: adminCount }] = await db
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const [existingByEmail] = await db
      .select({ id: users.id, role: users.role, isActive: users.isActive })
      .from(users)
      .where(eq(users.email, target.email))
      .limit(1);

    console.log(
      `[AUDIT] Existing ADMIN count: ${adminCount}; target email exists: ${existingByEmail ? `YES (role=${existingByEmail.role})` : 'NO'}`,
    );

    if (adminCount > 0) {
      if (existingByEmail && existingByEmail.role === 'ADMIN') {
        console.log(
          '[PASS] Idempotent: akun ADMIN dengan email tersebut sudah aktif. Tidak ada perubahan dilakukan.',
        );
        return;
      }
      console.error(
        '[FAIL] Bootstrap ditolak: akun administrator (role=ADMIN) sudah ada di database.',
      );
      process.exit(1);
    }

    if (existingByEmail) {
      console.error(
        `[FAIL] Bootstrap ditolak: email sudah terdaftar dengan role=${existingByEmail.role}. Akun biasa tidak boleh dinaikkan otomatis menjadi ADMIN.`,
      );
      process.exit(1);
    }

    if (isDryRun) {
      console.log(
        '[PASS] Dry-run sukses: database siap untuk pembuatan akun ADMIN pertama. Tidak ada data yang ditulis.',
      );
      return;
    }

    const passwordHash = await hashPassword(envCheck.passwordForHashing);

    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK_KEY})`);

      const [{ value: txAdminCount }] = await tx
        .select({ value: count() })
        .from(users)
        .where(eq(users.role, 'ADMIN'));

      if (txAdminCount > 0) {
        const [txSelf] = await tx
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.email, target.email))
          .limit(1);
        if (txSelf?.role === 'ADMIN') {
          return { status: 'ALREADY_EXISTS' as const };
        }
        return {
          status: 'REJECTED' as const,
          reason: 'Akun administrator (role=ADMIN) sudah ada di database.',
        };
      }

      const [txExisting] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.email, target.email))
        .limit(1);
      if (txExisting) {
        return {
          status: 'REJECTED' as const,
          reason: `Email sudah terdaftar sebagai role=${txExisting.role}.`,
        };
      }

      const [created] = await tx
        .insert(users)
        .values({
          name: target.name,
          email: target.email,
          passwordHash,
          role: 'ADMIN',
          isActive: true,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });

      if (!created) {
        throw new Error('Insert akun ADMIN tidak mengembalikan baris.');
      }

      await tx.insert(activityLogs).values({
        actorId: created.id,
        actorName: created.name,
        action: 'BOOTSTRAP',
        entityType: 'ADMIN',
        entityName: `Bootstrap akun administrator pertama (${created.email})`,
      });

      return { status: 'CREATED' as const, user: created };
    });

    if (outcome.status === 'ALREADY_EXISTS') {
      console.log('[PASS] Idempotent: akun ADMIN sudah tersedia. Tidak ada perubahan dilakukan.');
      return;
    }

    if (outcome.status === 'REJECTED') {
      console.error(`[FAIL] Bootstrap ditolak: ${outcome.reason}`);
      process.exit(1);
    }

    console.log(
      `[PASS] Akun administrator pertama berhasil dibuat: id=${outcome.user.id}, email=${outcome.user.email}, role=${outcome.user.role} (password & hash tidak dicetak).`,
    );
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main().catch((err) => {
  console.error('[FAIL] Bootstrap admin gagal:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
