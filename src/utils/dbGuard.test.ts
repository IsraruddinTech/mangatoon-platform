import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isDatabaseConfiguredFromEnv,
  isStrictDatabaseRequired,
  resolveAppEnvironment,
  resolveDataMode,
  resolveDatabaseUrl,
  resolveMigrationDatabaseUrl,
  shouldUsePostgresSsl,
} from './dbGuard.ts';

test('resolveAppEnvironment distinguishes development, staging/preview, and production including Vercel env', () => {
  assert.equal(resolveAppEnvironment({ NODE_ENV: 'development' }), 'development');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }), 'staging');
  assert.equal(resolveAppEnvironment({ VERCEL_ENV: 'preview', NODE_ENV: 'production' }), 'staging');
  assert.equal(resolveAppEnvironment({ VERCEL_ENV: 'production', NODE_ENV: 'development' }), 'production');
  assert.equal(resolveAppEnvironment({ NODE_ENV: 'production' }), 'production');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'prod' }), 'production');
});

test('Vercel, staging, preview, and production NEVER allow silent mockApi fallback', () => {
  const vercelPreview = resolveDataMode({ VERCEL: '1', VERCEL_ENV: 'preview' });
  assert.equal(vercelPreview.strictDatabaseRequired, true);
  assert.equal(vercelPreview.allowMockFallback, false);

  const staging = resolveDataMode({ APP_ENV: 'staging', NODE_ENV: 'production' });
  assert.equal(staging.strictDatabaseRequired, true);
  assert.equal(staging.allowMockFallback, false);

  const prodWithOverrideAttempt = resolveDataMode({
    NODE_ENV: 'production',
    ALLOW_MOCK_API: 'true',
  });
  assert.equal(prodWithOverrideAttempt.strictDatabaseRequired, true);
  assert.equal(prodWithOverrideAttempt.allowMockFallback, false);
});

test('development allows mock fallback only when DATABASE_URL is absent and not disabled', () => {
  const devNoDb = resolveDataMode({ NODE_ENV: 'development' });
  assert.equal(devNoDb.strictDatabaseRequired, false);
  assert.equal(devNoDb.allowMockFallback, true);

  const devRequireReal = resolveDataMode({ NODE_ENV: 'development', REQUIRE_REAL_DB: 'true' });
  assert.equal(devRequireReal.strictDatabaseRequired, true);
  assert.equal(devRequireReal.allowMockFallback, false);

  const devNoMock = resolveDataMode({ NODE_ENV: 'development', ALLOW_MOCK_API: 'false' });
  assert.equal(devNoMock.allowMockFallback, false);
});

test('resolveDatabaseUrl and resolveMigrationDatabaseUrl prefer Neon env vars cleanly', () => {
  assert.equal(resolveDatabaseUrl({}), '');
  assert.equal(
    resolveDatabaseUrl({ DATABASE_URL: 'postgres://pooler.neon.tech/db?sslmode=require' }),
    'postgres://pooler.neon.tech/db?sslmode=require',
  );
  assert.equal(
    resolveDatabaseUrl({ POSTGRES_URL: 'postgres://alias.neon.tech/db' }),
    'postgres://alias.neon.tech/db',
  );
  assert.equal(
    resolveMigrationDatabaseUrl({
      DATABASE_URL: 'postgres://pooler.neon.tech/db',
      DATABASE_URL_UNPOOLED: 'postgres://direct.neon.tech/db',
    }),
    'postgres://direct.neon.tech/db',
  );
  assert.equal(isDatabaseConfiguredFromEnv({ DATABASE_URL: 'postgres://pooler.neon.tech/db' }), true);
  assert.equal(isDatabaseConfiguredFromEnv({}), false);
  assert.equal(isStrictDatabaseRequired({ VERCEL: '1' }), true);
});

test('shouldUsePostgresSsl enforces TLS for Neon/remote hosts and respects localhost/disable', () => {
  assert.equal(shouldUsePostgresSsl('postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=require'), true);
  assert.equal(shouldUsePostgresSsl('postgres://user:pass@ep-demo.neon.tech/neondb'), true);
  assert.equal(shouldUsePostgresSsl('postgres://user:pass@localhost:5432/neondb'), false);
  assert.equal(shouldUsePostgresSsl('postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=disable'), false);
});
