#!/usr/bin/env node
/**
 * Non-destructive Neon PostgreSQL audit & migration runner for MangaToon (Vercel).
 *
 * Usage:
 *   node scripts/verify-db-migration.mjs --audit
 *   node scripts/verify-db-migration.mjs --apply --confirm-backup
 *
 * Security:
 *   - Reads DATABASE_URL_UNPOOLED / DATABASE_URL strictly from environment variables.
 *   - Never prints passwords or connection strings.
 *   - Never runs DROP TABLE, TRUNCATE, or database resets.
 */
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import pg from 'pg';

const args = new Set(process.argv.slice(2));
const shouldApply = args.has('--apply');
const confirmBackup = args.has('--confirm-backup');

const LEGACY_TABLES = [
  'users',
  'genres',
  'mangas',
  'manga_genres',
  'chapters',
  'chapter_pages',
  'bookmarks',
  'activity_logs',
];

const NEW_TABLES = [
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

const EXPECTED_INDEXES = [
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
  'mangas_public_country_idx',
  'mangas_publication_year_idx',
  'user_sessions_user_idx',
  'user_sessions_expires_idx',
  'password_reset_tokens_user_idx',
  'password_reset_tokens_expires_idx',
];

const connectionString = (
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  ''
).trim();

if (!connectionString) {
  console.error(
    'STOP: DATABASE_URL_UNPOOLED or DATABASE_URL is required in environment variables.',
  );
  console.error('No credentials were logged or requested.');
  process.exit(2);
}

if (shouldApply && !confirmBackup) {
  console.error(
    'STOP: Refusing to apply migration without --confirm-backup after verifying a Neon branch/backup.',
  );
  process.exit(2);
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

async function main() {
  const client = new pg.Client({
    connectionString,
    ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 15000,
  });

  await client.connect();
  try {
    const ping = await client.query('SELECT 1 AS ok, current_database() AS db');
    console.log(`[PASS] Connected to Neon PostgreSQL (SELECT 1 ok=${ping.rows[0].ok}, db=${ping.rows[0].db})`);

    const getCounts = async (tableNames) => {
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
    };

    const beforeLegacy = await getCounts(LEGACY_TABLES);
    const beforeNew = await getCounts(NEW_TABLES);
    console.log('[AUDIT] Core table counts (before):', JSON.stringify(beforeLegacy));
    console.log('[AUDIT] Enhancement/auth table counts (before):', JSON.stringify(beforeNew));

    const missingLegacy = LEGACY_TABLES.filter((t) => beforeLegacy[t] === null);
    if (missingLegacy.length > 0) {
      console.error('[FAIL] Missing core tables:', missingLegacy.join(', '));
      process.exit(1);
    }

    if (shouldApply) {
      const migrationFiles = [
        'docs/migrations/0002_platform_enhancements.sql',
        'docs/migrations/0003_merge_scifi_genre.sql',
        'docs/migrations/0004_user_sessions_and_auth.sql',
      ];
      for (const relPath of migrationFiles) {
        const sqlPath = path.resolve(process.cwd(), relPath);
        if (!fs.existsSync(sqlPath)) continue;
        const migrationSql = fs.readFileSync(sqlPath, 'utf8');
        if (/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(migrationSql)) {
          console.error(`[FAIL] Migration safety check rejected destructive SQL in ${relPath}.`);
          process.exit(1);
        }
        console.log(`[APPLY] Running ${relPath} ...`);
        await client.query(migrationSql);
        console.log(`[PASS] ${relPath} committed.`);
      }
    }

    const afterLegacy = await getCounts(LEGACY_TABLES);
    const afterNew = await getCounts(NEW_TABLES);
    const avatarCol = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='avatar_url'`,
    );
    const idxRes = await client.query(`SELECT indexname FROM pg_indexes WHERE schemaname='public'`);
    const presentIndexes = new Set(idxRes.rows.map((r) => r.indexname));
    const missingIndexes = EXPECTED_INDEXES.filter((i) => !presentIndexes.has(i));

    const fkRes = await client.query(
      `SELECT tc.table_name
       FROM information_schema.table_constraints tc
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
    );

    const migExists = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    const migRows = migExists.rows[0].reg
      ? (await client.query(`SELECT id, applied_at FROM schema_migrations ORDER BY applied_at`)).rows
      : [];

    for (const t of LEGACY_TABLES) {
      if (afterLegacy[t] < beforeLegacy[t]) {
        console.error(`[FAIL] Row count decreased on ${t}: ${beforeLegacy[t]} -> ${afterLegacy[t]}`);
        process.exit(1);
      }
    }

    console.log('[POST] users.avatar_url:', avatarCol.rows.length === 1 ? 'PRESENT' : 'MISSING');
    console.log('[POST] Enhancement/auth tables (after):', JSON.stringify(afterNew));
    console.log('[POST] Missing indexes:', missingIndexes.length === 0 ? 'NONE' : missingIndexes.join(', '));
    console.log('[POST] Foreign keys count:', fkRes.rows.length);
    console.log('[POST] schema_migrations rows:', JSON.stringify(migRows));
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[FAIL] Database audit/migration failed:', err.message);
  process.exit(1);
});
