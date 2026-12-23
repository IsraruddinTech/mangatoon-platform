import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isDatabaseConfiguredFromEnv,
  isStrictDatabaseRequired,
  resolveAppEnvironment,
  resolveDataMode,
} from './dbGuard.ts';

test('resolveAppEnvironment distinguishes development, staging, and production', () => {
  assert.equal(resolveAppEnvironment({ NODE_ENV: 'development' }), 'development');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'staging', NODE_ENV: 'production' }), 'staging');
  assert.equal(resolveAppEnvironment({ NODE_ENV: 'production' }), 'production');
  assert.equal(resolveAppEnvironment({ APP_ENV: 'prod' }), 'production');
});

test('staging and production NEVER allow silent mockApi fallback', () => {
  const staging = resolveDataMode({ APP_ENV: 'staging', NODE_ENV: 'production' });
  assert.equal(staging.strictDatabaseRequired, true);
  assert.equal(staging.allowMockFallback, false);

  const prod = resolveDataMode({ NODE_ENV: 'production' });
  assert.equal(prod.strictDatabaseRequired, true);
  assert.equal(prod.allowMockFallback, false);

  const prodWithOverrideAttempt = resolveDataMode({
    NODE_ENV: 'production',
    ALLOW_MOCK_API: 'true',
  });
  assert.equal(prodWithOverrideAttempt.strictDatabaseRequired, true);
  assert.equal(prodWithOverrideAttempt.allowMockFallback, false);
});

test('development allows mock fallback only when DB is absent and not disabled', () => {
  const devNoDb = resolveDataMode({ NODE_ENV: 'development' });
  assert.equal(devNoDb.strictDatabaseRequired, false);
  assert.equal(devNoDb.allowMockFallback, true);

  const devRequireReal = resolveDataMode({ NODE_ENV: 'development', REQUIRE_REAL_DB: 'true' });
  assert.equal(devRequireReal.strictDatabaseRequired, true);
  assert.equal(devRequireReal.allowMockFallback, false);

  const devNoMock = resolveDataMode({ NODE_ENV: 'development', ALLOW_MOCK_API: 'false' });
  assert.equal(devNoMock.allowMockFallback, false);
});

test('isDatabaseConfiguredFromEnv requires SQL_HOST, SQL_DB_NAME, and SQL_USER', () => {
  assert.equal(isDatabaseConfiguredFromEnv({ SQL_HOST: 'x', SQL_DB_NAME: 'y' }), false);
  assert.equal(
    isDatabaseConfiguredFromEnv({ SQL_HOST: 'x', SQL_DB_NAME: 'y', SQL_USER: 'z' }),
    true,
  );
  assert.equal(isStrictDatabaseRequired({ APP_ENV: 'staging' }), true);
});
