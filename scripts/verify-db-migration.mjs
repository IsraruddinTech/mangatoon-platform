#!/usr/bin/env node
/**
 * Non-destructive Cloud SQL staging audit & migration runner for MangaToon.
 *
 * Usage:
 *   node scripts/verify-db-migration.mjs --audit
 *   node scripts/verify-db-migration.mjs --apply --confirm-backup
 *
 * Security:
 *   - Reads connection settings strictly from environment variables / Secret Manager.
 *   - Never prints passwords or connection strings.
 *   - Never runs DROP TABLE, TRUNCATE, DELETE, or database resets.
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
];

const host = (process.env.SQL_HOST || '').trim();
const database = (process.env.SQL_DB_NAME || '').trim();
const user = (process.env.SQL_ADMIN_USER || process.env.SQL_USER || '').trim();
const password = process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD || '';
const ssl = (process.env.SQL_SSL || '').trim().toLowerCase() === 'true';

if (!host || !database || !user) {
  console.error(
    'STOP: SQL_HOST, SQL_DB_NAME, and SQL_USER (or SQL_ADMIN_USER) are required in environment secrets.',
  );
  console.error('No credentials were logged or requested.');
  process.exit(2);
}

if (shouldApply && !confirmBackup) {
  console.error(
    'STOP: Refusing to apply migration without --confirm-backup after verifying a Cloud SQL snapshot/backup.',
  );
  process.exit(2);
}

async function main() {
  const client = new pg.Client({
    host,
    database,
    user,
    password,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 15000,
  });

  await client.connect();
  try {
    // 1. Connectivity check
    const ping = await client.query('SELECT 1 AS ok, current_database() AS db');
    console.log(`[PASS] Connected (SELECT 1 ok=${ping.rows[0].ok}, db=${ping.rows[0].db})`);

    const getCounts = async (tableNames) => {
      const counts = {};
      for (const t of tableNames) {
        const existsRes = await client.query(
          `SELECT to_regclass($1) AS reg`,
          [`public.${t}`],
        );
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
    console.log('[AUDIT] Legacy table counts (before):', JSON.stringify(beforeLegacy));
    console.log('[AUDIT] Enhancement table counts (before):', JSON.stringify(beforeNew));

    const missingLegacy = LEGACY_TABLES.filter((t) => beforeLegacy[t] === null);
    if (missingLegacy.length > 0) {
      console.error('[FAIL] Missing legacy tables:', missingLegacy.join(', '));
      process.exit(1);
    }

    if (shouldApply) {
      const sqlPath = path.resolve(process.cwd(), 'docs/migrations/0002_platform_enhancements.sql');
      const migrationSql = fs.readFileSync(sqlPath, 'utf8');
      if (/\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i.test(migrationSql)) {
        console.error('[FAIL] Migration safety check rejected destructive SQL statement.');
        process.exit(1);
      }
      console.log('[APPLY] Running docs/migrations/0002_platform_enhancements.sql ...');
      await client.query(migrationSql);
      console.log('[PASS] Migration transaction committed.');
    }

    // 2. Post-check tables, users.avatar_url, indexes, FKs, migration history
    const afterLegacy = await getCounts(LEGACY_TABLES);
    const afterNew = await getCounts(NEW_TABLES);
    const avatarCol = await client.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='avatar_url'`,
    );
    const idxRes = await client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname='public'`,
    );
    const presentIndexes = new Set(idxRes.rows.map((r) => r.indexname));
    const missingIndexes = EXPECTED_INDEXES.filter((i) => !presentIndexes.has(i));

    const fkRes = await client.query(
      `SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
       ORDER BY tc.table_name, kcu.column_name`,
    );

    const migExists = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    const migRows = migExists.rows[0].reg
      ? (await client.query(`SELECT id, applied_at FROM schema_migrations ORDER BY applied_at`)).rows
      : [];

    // Ensure no legacy row counts decreased
    for (const t of LEGACY_TABLES) {
      if (afterLegacy[t] < beforeLegacy[t]) {
        console.error(`[FAIL] Row count decreased on ${t}: ${beforeLegacy[t]} -> ${afterLegacy[t]}`);
        process.exit(1);
      }
    }

    console.log('[POST] users.avatar_url:', avatarCol.rows.length === 1 ? 'PRESENT' : 'MISSING');
    console.log('[POST] Enhancement tables (after):', JSON.stringify(afterNew));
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
