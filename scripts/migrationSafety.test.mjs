import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stripCommentsAndLiterals, validateMigrationSql } from './migrationSafety.mjs';

test('ignores DROP TABLE inside line comments and nested block comments', () => {
  const sql = `
    -- NO DROP TABLE
    /* outer comment
       /* nested DROP TABLE users */
       DROP DATABASE prod;
    */
    CREATE TABLE IF NOT EXISTS safe_items (id serial PRIMARY KEY);
  `;
  const result = validateMigrationSql(sql, 'docs/migrations/0001_initial_schema.sql');
  assert.equal(result.ok, true);
  assert.deepEqual(result.violations, []);
});

test('ignores TRUNCATE inside comments', () => {
  const sql = `
    -- NO TRUNCATE
    /* Do not TRUNCATE any table */
    CREATE INDEX IF NOT EXISTS safe_idx ON safe_items (id);
  `;
  const result = validateMigrationSql(sql, 'docs/migrations/0002_platform_enhancements.sql');
  assert.equal(result.ok, true);
  assert.deepEqual(result.violations, []);
});

test('ignores destructive keywords inside single-quoted, escaped, and data dollar-quoted string literals', () => {
  const sql = `
    INSERT INTO schema_migrations (id, description)
    VALUES (
      '0099_note',
      'We do not run DROP TABLE users, TRUNCATE logs, or DELETE FROM mangas'
    )
    ON CONFLICT (id) DO NOTHING;
    SELECT E'escaped \\' DROP TABLE users; TRUNCATE users;';
    SELECT $$DROP SCHEMA public; DELETE FROM users;$$;
  `;
  const result = validateMigrationSql(sql, 'docs/migrations/0002_platform_enhancements.sql');
  assert.equal(result.ok, true);
  assert.deepEqual(result.violations, []);
  const stripped = stripCommentsAndLiterals(sql);
  assert.equal(/DROP\s+TABLE/i.test(stripped), false);
});

test('rejects executable DROP TABLE (including double-quoted identifiers)', () => {
  const r1 = validateMigrationSql('DROP TABLE users;', '0001_initial_schema.sql');
  assert.equal(r1.ok, false);
  assert.match(r1.violations[0], /DROP TABLE/);

  const r2 = validateMigrationSql('DROP TABLE IF EXISTS "users";', '0001_initial_schema.sql');
  assert.equal(r2.ok, false);
  assert.match(r2.violations[0], /DROP TABLE/);
});

test('rejects executable DROP DATABASE, DROP SCHEMA, ALTER TABLE DROP COLUMN, and dynamic EXECUTE', () => {
  assert.equal(validateMigrationSql('DROP DATABASE mangatoon;', '0001_initial_schema.sql').ok, false);
  assert.equal(validateMigrationSql('DROP SCHEMA public CASCADE;', '0001_initial_schema.sql').ok, false);
  assert.equal(validateMigrationSql('ALTER TABLE users DROP COLUMN email;', '0002_platform_enhancements.sql').ok, false);
  assert.equal(
    validateMigrationSql(
      `DO $$ BEGIN EXECUTE 'DROP TABLE users'; END $$;`,
      '0003_merge_scifi_genre.sql',
    ).ok,
    false,
  );
});

test('rejects executable TRUNCATE (top-level and inside DO $$ block)', () => {
  const r1 = validateMigrationSql('TRUNCATE TABLE mangas;', '0001_initial_schema.sql');
  assert.equal(r1.ok, false);
  assert.match(r1.violations[0], /TRUNCATE/);

  const r2 = validateMigrationSql(
    `DO $body$ BEGIN TRUNCATE users; END $body$;`,
    '0003_merge_scifi_genre.sql',
  );
  assert.equal(r2.ok, false);
  assert.match(r2.violations[0], /TRUNCATE/);
});

test('allows ALTER COLUMN ... DROP NOT NULL and foreign key ON DELETE CASCADE / SET NULL', () => {
  const sql = `
    CREATE TABLE IF NOT EXISTS user_sessions (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id integer REFERENCES users(id) ON DELETE SET NULL
    );
    ALTER TABLE users ALTER COLUMN uid DROP NOT NULL;
  `;
  const result = validateMigrationSql(sql, '0004_user_sessions_and_auth.sql');
  assert.equal(result.ok, true);
  assert.deepEqual(result.violations, []);
});

test('rejects unknown executable DELETE statements in any migration file', () => {
  const r1 = validateMigrationSql('DELETE FROM users WHERE id = 1;', '0001_initial_schema.sql');
  assert.equal(r1.ok, false);
  assert.match(r1.violations[0], /Unauthorized executable DELETE/);

  const r2 = validateMigrationSql(
    'DELETE FROM manga_genres WHERE genre_id = v_source_id;',
    '0002_platform_enhancements.sql',
  );
  assert.equal(r2.ok, false);
  assert.match(r2.violations[0], /Unauthorized executable DELETE/);

  const r3 = validateMigrationSql(
    'DELETE FROM genres WHERE slug = \'sci-fi\';',
    '0003_merge_scifi_genre.sql',
  );
  assert.equal(r3.ok, false);
  assert.match(r3.violations[0], /Unauthorized executable DELETE/);
});

test('rejects allowlisted DELETE in 0003 when required safeguard context is missing or duplicated', () => {
  const missingContext = `
    DO $$
    BEGIN
      DELETE FROM manga_genres WHERE genre_id = v_source_id;
    END $$;
  `;
  const r1 = validateMigrationSql(missingContext, '0003_merge_scifi_genre.sql');
  assert.equal(r1.ok, false);
  assert.match(r1.violations[0], /missing required safeguard context/);

  const duplicated = `
    DO $$
    BEGIN
      IF v_source_id IS NOT NULL AND v_target_id IS NOT NULL AND v_source_id <> v_target_id THEN
        INSERT INTO manga_genres (manga_id, genre_id)
        SELECT manga_id, v_target_id
        FROM manga_genres
        WHERE genre_id = v_source_id
        ON CONFLICT (manga_id, genre_id) DO NOTHING;

        DELETE FROM manga_genres WHERE genre_id = v_source_id;
        DELETE FROM manga_genres WHERE genre_id = v_source_id;
      END IF;
    END $$;
  `;
  const r2 = validateMigrationSql(duplicated, '0003_merge_scifi_genre.sql');
  assert.equal(r2.ok, false);
  assert.match(r2.violations[0], /Duplicate allowlisted DELETE/);
});

test('validates all four real repository migration files (0001-0004) accurately', () => {
  const files = [
    { rel: 'docs/migrations/0001_initial_schema.sql', expectedAllowedDeletes: 0 },
    { rel: 'docs/migrations/0002_platform_enhancements.sql', expectedAllowedDeletes: 0 },
    { rel: 'docs/migrations/0003_merge_scifi_genre.sql', expectedAllowedDeletes: 3 },
    { rel: 'docs/migrations/0004_user_sessions_and_auth.sql', expectedAllowedDeletes: 0 },
  ];

  for (const { rel, expectedAllowedDeletes } of files) {
    const sql = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const result = validateMigrationSql(sql, rel);
    assert.equal(result.ok, true, `${rel} failed: ${result.violations.join('; ')}`);
    assert.equal(
      result.allowedDeletes.length,
      expectedAllowedDeletes,
      `${rel} expected ${expectedAllowedDeletes} allowlisted DELETE(s), got ${result.allowedDeletes.length}`,
    );
  }
});
