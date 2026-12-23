#!/usr/bin/env node
/**
 * Non-destructive Neon PostgreSQL audit & sequential migration runner for MangaToon (Vercel).
 *
 * Usage:
 *   node scripts/verify-db-migration.mjs --audit
 *   node scripts/verify-db-migration.mjs --apply --confirm-backup
 *   node scripts/verify-db-migration.mjs --apply --confirm-backup --strict-unpooled
 *
 * Security:
 *   - Reads DATABASE_URL / DATABASE_URL_UNPOOLED strictly from environment variables.
 *   - Never prints passwords, tokens, hostnames, or connection strings.
 *   - Never runs DROP TABLE, TRUNCATE, or database resets.
 */
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import pg from 'pg';
import { validateMigrationSql } from './migrationSafety.mjs';

const args = new Set(process.argv.slice(2));
const shouldApply = args.has('--apply');
const confirmBackup = args.has('--confirm-backup');
const strictUnpooled = args.has('--strict-unpooled');
const checkSafetyOnly = args.has('--check-safety');

const CORE_TABLES = [
  'users',
  'genres',
  'mangas',
  'manga_genres',
  'chapters',
  'chapter_pages',
  'bookmarks',
  'activity_logs',
];

const ENHANCEMENT_AND_AUTH_TABLES = [
  'reading_progress',
  'reading_history',
  'user_genre_preferences',
  'manga_ratings',
  'manga_reviews',
  'review_likes',
  'notifications',
  'content_import_logs',
  'user_sessions',
  'password_reset_tokens',
];

const ALL_EXPECTED_TABLES = [...CORE_TABLES, ...ENHANCEMENT_AND_AUTH_TABLES];

const MIGRATION_FILES = [
  'docs/migrations/0001_initial_schema.sql',
  'docs/migrations/0002_platform_enhancements.sql',
  'docs/migrations/0003_merge_scifi_genre.sql',
  'docs/migrations/0004_user_sessions_and_auth.sql',
];

const EXPECTED_INDEXES = [
  'users_role_idx',
  'users_created_at_idx',
  'genres_name_idx',
  'mangas_source_external_uidx',
  'mangas_public_country_idx',
  'mangas_publication_year_idx',
  'chapters_manga_number_uidx',
  'chapter_pages_chapter_num_uidx',
  'bookmarks_user_manga_uidx',
  'reading_progress_user_manga_uidx',
  'reading_progress_user_last_idx',
  'reading_history_user_chapter_uidx',
  'reading_history_user_last_idx',
  'user_genre_prefs_genre_idx',
  'manga_ratings_user_manga_uidx',
  'manga_ratings_manga_idx',
  'manga_reviews_user_manga_uidx',
  'manga_reviews_manga_idx',
  'manga_reviews_hidden_idx',
  'review_likes_user_idx',
  'notifications_user_read_idx',
  'notifications_user_created_idx',
  'content_import_logs_created_idx',
  'user_sessions_user_idx',
  'user_sessions_expires_idx',
  'password_reset_tokens_user_idx',
  'password_reset_tokens_expires_idx',
];

function isSet(key) {
  return Boolean(process.env[key] && process.env[key].trim().length > 0);
}

function inspectUrlShape(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return {
      valid: true,
      protocol: parsed.protocol,
      isNeon: host.endsWith('.neon.tech'),
      isPooled: host.includes('-pooler.'),
      isSingaporeRegion: host.includes('ap-southeast-1'),
      hasSslParam: parsed.searchParams.has('sslmode'),
    };
  } catch {
    return {
      valid: false,
      protocol: 'invalid',
      isNeon: false,
      isPooled: false,
      isSingaporeRegion: false,
      hasSslParam: false,
    };
  }
}

function shouldUseSsl(url) {
  const lower = url.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('sslmode=require') || lower.includes('sslmode=verify-full')) return true;
  try {
    const parsed = new URL(url);
    return parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1';
  } catch {
    return true;
  }
}

if (checkSafetyOnly) {
  let hasError = false;
  for (const relPath of MIGRATION_FILES) {
    const sqlPath = path.resolve(process.cwd(), relPath);
    if (!fs.existsSync(sqlPath)) {
      console.error(`[FAIL] Missing migration file: ${relPath}`);
      hasError = true;
      continue;
    }
    const migrationSql = fs.readFileSync(sqlPath, 'utf8');
    const safety = validateMigrationSql(migrationSql, relPath);
    if (!safety.ok) {
      console.error(`[FAIL] ${relPath}:`);
      for (const v of safety.violations) console.error(`  - ${v}`);
      hasError = true;
    } else if (safety.allowedDeletes.length > 0) {
      console.log(
        `[PASS] ${relPath} (${safety.allowedDeletes.length} allowlisted DELETE(s) verified: ${safety.allowedDeletes.map((d) => d.table).join(', ')})`,
      );
    } else {
      console.log(`[PASS] ${relPath} (0 destructive operations)`);
    }
  }
  process.exit(hasError ? 1 : 0);
}

// 1. Report presence of environment variables (NEVER print values or hostnames)
const envPresence = {
  DATABASE_URL: isSet('DATABASE_URL'),
  DATABASE_URL_UNPOOLED: isSet('DATABASE_URL_UNPOOLED'),
  POSTGRES_URL: isSet('POSTGRES_URL'),
  POSTGRES_URL_NON_POOLING: isSet('POSTGRES_URL_NON_POOLING'),
};
console.log('[ENV] Variable presence:', JSON.stringify(envPresence));

if (envPresence.DATABASE_URL) {
  console.log('[ENV] DATABASE_URL shape:', JSON.stringify(inspectUrlShape(process.env.DATABASE_URL.trim())));
}
if (envPresence.DATABASE_URL_UNPOOLED) {
  console.log(
    '[ENV] DATABASE_URL_UNPOOLED shape:',
    JSON.stringify(inspectUrlShape(process.env.DATABASE_URL_UNPOOLED.trim())),
  );
}

const migrationCandidates = [
  ['DATABASE_URL_UNPOOLED', process.env.DATABASE_URL_UNPOOLED],
  ['POSTGRES_URL_NON_POOLING', process.env.POSTGRES_URL_NON_POOLING],
  ['DATABASE_URL', process.env.DATABASE_URL],
  ['POSTGRES_URL', process.env.POSTGRES_URL],
];

const chosen = migrationCandidates.find(([, val]) => typeof val === 'string' && val.trim().length > 0);
if (!chosen) {
  console.error('[FAIL] DATABASE_URL_UNPOOLED or DATABASE_URL is required in environment variables.');
  console.error('No credentials were logged or requested.');
  process.exit(2);
}

const [chosenKey, chosenRaw] = chosen;
const connectionString = chosenRaw.trim();
const isUnpooledKey = chosenKey === 'DATABASE_URL_UNPOOLED' || chosenKey === 'POSTGRES_URL_NON_POOLING';
console.log(`[ENV] Migration connection selected from: ${chosenKey}`);

if (!isUnpooledKey) {
  const msg =
    'DATABASE_URL_UNPOOLED is not set; using fallback pooled variable for migration.';
  if (strictUnpooled) {
    console.error(`[FAIL] ${msg} Aborting because --strict-unpooled is enabled.`);
    process.exit(2);
  }
  console.warn(`[WARNING] ${msg}`);
}

const shape = inspectUrlShape(connectionString);
if (!shape.valid) {
  console.error('[FAIL] Selected connection string is not a valid URL.');
  process.exit(2);
}
if (!shape.isNeon) {
  console.warn('[WARNING] Host does not appear to end with .neon.tech (verify target project).');
}
if (shape.isPooled && shouldApply) {
  console.warn('[WARNING] Applying DDL through a pooled endpoint (-pooler.). Prefer DATABASE_URL_UNPOOLED.');
}
if (shape.isNeon && !shape.isSingaporeRegion) {
  console.warn('[WARNING] Neon endpoint does not include Singapore region marker (ap-southeast-1). Verify mangatoon-db-sg.');
} else if (shape.isSingaporeRegion) {
  console.log('[PASS] Neon endpoint region matches Singapore (ap-southeast-1).');
}

if (shouldApply && !confirmBackup) {
  console.error(
    '[FAIL] Refusing to apply migrations without --confirm-backup after verifying a Neon branch/backup.',
  );
  process.exit(2);
}

async function getExistingPublicTables(client) {
  const res = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  );
  return res.rows.map((r) => r.tablename);
}

async function getCounts(client, tableNames) {
  const counts = {};
  for (const t of tableNames) {
    const existsRes = await client.query(`SELECT to_regclass($1) AS reg`, [`public.${t}`]);
    if (!existsRes.rows[0].reg) {
      counts[t] = null;
    } else {
      const r = await client.query(`SELECT count(*)::int AS c FROM "${t}"`);
      counts[t] = r.rows[0].c;
    }
  }
  return counts;
}

async function main() {
  const client = new pg.Client({
    connectionString,
    ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 15000,
  });

  await client.connect();
  try {
    const ping = await client.query(
      `SELECT 1 AS ok, current_database() AS db, current_setting('TimeZone') AS tz, split_part(version(), ' ', 1) || ' ' || split_part(version(), ' ', 2) AS pg_version`,
    );
    const meta = ping.rows[0];
    console.log(
      `[PASS] Connected via ${chosenKey} (SELECT 1 ok=${meta.ok}, db=${meta.db}, version=${meta.pg_version}, tz=${meta.tz})`,
    );

    const existingTablesBefore = await getExistingPublicTables(client);
    const dbState =
      existingTablesBefore.length === 0
        ? 'EMPTY'
        : CORE_TABLES.every((t) => existingTablesBefore.includes(t))
          ? 'CORE_PRESENT'
          : 'PARTIAL';
    console.log(
      `[AUDIT] Database state: ${dbState} (public tables count=${existingTablesBefore.length})`,
    );
    if (existingTablesBefore.length > 0) {
      console.log('[AUDIT] Existing public tables:', existingTablesBefore.join(', '));
    }

    const beforeCore = await getCounts(client, CORE_TABLES);
    const beforeExt = await getCounts(client, ENHANCEMENT_AND_AUTH_TABLES);
    console.log('[AUDIT] Core table counts (before):', JSON.stringify(beforeCore));
    console.log('[AUDIT] Enhancement/auth table counts (before):', JSON.stringify(beforeExt));

    if (shouldApply) {
      for (const relPath of MIGRATION_FILES) {
        const sqlPath = path.resolve(process.cwd(), relPath);
        if (!fs.existsSync(sqlPath)) {
          console.error(`[FAIL] Missing migration file: ${relPath}`);
          process.exit(1);
        }
        const migrationSql = fs.readFileSync(sqlPath, 'utf8');
        const safety = validateMigrationSql(migrationSql, relPath);
        if (!safety.ok) {
          console.error(`[FAIL] Safety check rejected destructive SQL in ${relPath}:`);
          for (const v of safety.violations) {
            console.error(`  - ${v}`);
          }
          process.exit(1);
        }
        if (safety.allowedDeletes.length > 0) {
          console.log(
            `[AUDIT] ${relPath}: ${safety.allowedDeletes.length} allowlisted DELETE(s) verified with safeguard context.`,
          );
        }
        console.log(`[APPLY] Running ${relPath} ...`);
        await client.query(migrationSql);
        console.log(`[PASS] ${relPath} committed.`);
      }
    } else if (dbState === 'EMPTY') {
      console.warn(
        '[WARNING] Database is EMPTY. Re-run with --apply --confirm-backup to execute migrations 0001 through 0004.',
      );
      return;
    }

    const afterCore = await getCounts(client, CORE_TABLES);
    const afterExt = await getCounts(client, ENHANCEMENT_AND_AUTH_TABLES);

    // Ensure no existing table lost rows
    for (const t of ALL_EXPECTED_TABLES) {
      const beforeCount = t in beforeCore ? beforeCore[t] : beforeExt[t];
      const afterCount = t in afterCore ? afterCore[t] : afterExt[t];
      if (typeof beforeCount === 'number' && typeof afterCount === 'number' && afterCount < beforeCount) {
        console.error(`[FAIL] Row count decreased on ${t}: ${beforeCount} -> ${afterCount}`);
        process.exit(1);
      }
    }

    const missingTables = ALL_EXPECTED_TABLES.filter((t) =>
      t in afterCore ? afterCore[t] === null : afterExt[t] === null,
    );

    const userColsRes = await client.query(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='users'`,
    );
    const userCols = new Map(userColsRes.rows.map((r) => [r.column_name, r.is_nullable]));

    const idxRes = await client.query(`SELECT indexname FROM pg_indexes WHERE schemaname='public'`);
    const presentIndexes = new Set(idxRes.rows.map((r) => r.indexname));
    const missingIndexes = EXPECTED_INDEXES.filter((i) => !presentIndexes.has(i));

    const fkRes = await client.query(
      `SELECT count(*)::int AS c FROM information_schema.table_constraints WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public'`,
    );

    const migExists = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    const migRows = migExists.rows[0].reg
      ? (await client.query(`SELECT id, applied_at FROM schema_migrations ORDER BY id`)).rows
      : [];

    let adminCount = null;
    if (afterCore.users !== null) {
      const adminRes = await client.query(`SELECT count(*)::int AS c FROM users WHERE role = 'ADMIN'`);
      adminCount = adminRes.rows[0].c;
    }

    console.log('[POST] Core table counts (after):', JSON.stringify(afterCore));
    console.log('[POST] Enhancement/auth tables (after):', JSON.stringify(afterExt));
    console.log('[POST] Missing tables:', missingTables.length === 0 ? 'NONE' : missingTables.join(', '));
    console.log('[POST] Missing indexes:', missingIndexes.length === 0 ? 'NONE' : missingIndexes.join(', '));
    console.log('[POST] users.avatar_url:', userCols.has('avatar_url') ? 'PRESENT' : 'MISSING');
    console.log('[POST] users.password_hash:', userCols.has('password_hash') ? 'PRESENT' : 'MISSING');
    console.log('[POST] users.uid nullable:', userCols.get('uid') === 'YES' ? 'YES' : String(userCols.get('uid')));
    console.log('[POST] Foreign keys count:', fkRes.rows[0].c);
    console.log('[POST] Admin accounts count:', adminCount);
    console.log('[POST] schema_migrations rows:', JSON.stringify(migRows));

    if (missingTables.length > 0 || missingIndexes.length > 0) {
      process.exit(1);
    }
    console.log('[PASS] Schema and migration verification succeeded.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[FAIL] Database audit/migration failed:', err.message);
  process.exit(1);
});
