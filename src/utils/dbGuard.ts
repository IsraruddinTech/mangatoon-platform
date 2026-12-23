export type AppEnvironment = 'development' | 'staging' | 'production';

export function resolveAppEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const vercelEnv = (env['VERCEL_ENV'] || '').trim().toLowerCase();
  if (vercelEnv === 'production') return 'production';
  if (vercelEnv === 'preview') return 'staging';

  const raw = (env['APP_ENV'] || '').trim().toLowerCase();
  if (raw === 'staging' || raw === 'preview') return 'staging';
  if (raw === 'production' || raw === 'prod') return 'production';
  if ((env['NODE_ENV'] || '').trim().toLowerCase() === 'production') return 'production';
  return 'development';
}

/**
 * Resolves the pooled runtime PostgreSQL connection URL (Neon on Vercel Marketplace).
 * Checks DATABASE_URL first, then POSTGRES_URL alias injected by Vercel integrations.
 */
export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env['DATABASE_URL'] || env['POSTGRES_URL'] || '').trim();
}

/**
 * Resolves the direct/unpooled PostgreSQL connection URL for migrations and schema admin.
 * Prefers DATABASE_URL_UNPOOLED (Neon), then falls back to POSTGRES_URL_NON_POOLING / DATABASE_URL.
 */
export function resolveMigrationDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env['DATABASE_URL_UNPOOLED'] ||
    env['POSTGRES_URL_NON_POOLING'] ||
    env['DATABASE_URL'] ||
    env['POSTGRES_URL'] ||
    ''
  ).trim();
}

export function isDatabaseConfiguredFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(resolveDatabaseUrl(env));
}

export function shouldUsePostgresSsl(connectionUrl: string): boolean {
  const lower = connectionUrl.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('sslmode=require') || lower.includes('sslmode=verify-full')) return true;
  try {
    const parsed = new URL(connectionUrl);
    return parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1';
  } catch {
    return true;
  }
}

/**
 * Determines whether the server must refuse to fall back to mockApi.ts.
 * Vercel deployments, staging, preview, and production ALWAYS require a real
 * Neon PostgreSQL connection and fail fast instead of serving mock data.
 */
export function isStrictDatabaseRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const appEnv = resolveAppEnvironment(env);
  if (appEnv === 'staging' || appEnv === 'production') {
    return true;
  }
  if ((env['VERCEL'] || '').trim() === '1') {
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
