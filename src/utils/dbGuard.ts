export type AppEnvironment = 'development' | 'staging' | 'production';

export function resolveAppEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const raw = (env['APP_ENV'] || '').trim().toLowerCase();
  if (raw === 'staging') return 'staging';
  if (raw === 'production' || raw === 'prod') return 'production';
  if ((env['NODE_ENV'] || '').trim().toLowerCase() === 'production') return 'production';
  return 'development';
}

export function isDatabaseConfiguredFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    (env['SQL_HOST'] || '').trim() &&
      (env['SQL_DB_NAME'] || '').trim() &&
      (env['SQL_USER'] || '').trim(),
  );
}

/**
 * Determines whether the server must refuse to fall back to mockApi.ts.
 * Staging and production ALWAYS require a real PostgreSQL connection and
 * must fail fast instead of silently serving mock data.
 */
export function isStrictDatabaseRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const appEnv = resolveAppEnvironment(env);
  if (appEnv === 'staging' || appEnv === 'production') {
    return true;
  }
  return (env['REQUIRE_REAL_DB'] || '').trim().toLowerCase() === 'true';
}

export function resolveDataMode(env: NodeJS.ProcessEnv = process.env): {
  appEnv: AppEnvironment;
  databaseConfigured: boolean;
  strictDatabaseRequired: boolean;
  allowMockFallback: boolean;
} {
  const appEnv = resolveAppEnvironment(env);
  const databaseConfigured = isDatabaseConfiguredFromEnv(env);
  const strictDatabaseRequired = isStrictDatabaseRequired(env);
  const allowMockFallback =
    !databaseConfigured &&
    !strictDatabaseRequired &&
    (env['ALLOW_MOCK_API'] || 'true').trim().toLowerCase() !== 'false';

  return {
    appEnv,
    databaseConfigured,
    strictDatabaseRequired,
    allowMockFallback,
  };
}
