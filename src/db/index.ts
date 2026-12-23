import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import {
  isDatabaseConfiguredFromEnv,
  isStrictDatabaseRequired,
  resolveDatabaseUrl,
  shouldUsePostgresSsl,
} from '../utils/dbGuard.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const databaseUrl = resolveDatabaseUrl(process.env);
export const isDatabaseConfigured = isDatabaseConfiguredFromEnv(process.env);
export const strictDatabaseRequired = isStrictDatabaseRequired(process.env);

export const createPool = () => {
  if (!isDatabaseConfigured || !databaseUrl) {
    return null;
  }
  if (!global._postgresPool) {
    const isServerless = (process.env['VERCEL'] || '').trim() === '1';
    const useSsl = shouldUsePostgresSsl(databaseUrl);

    global._postgresPool = new Pool({
      connectionString: databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: true } : false,
      // Keep pool small in Vercel serverless functions so concurrent warm containers
      // stay well within Neon pooled connection limits.
      max: isServerless ? 3 : 10,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle Neon PostgreSQL pool client:', err.message);
    });
  }
  return global._postgresPool;
};

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

let db: DrizzleDb;
const pool = createPool();
if (pool) {
  db = drizzle(pool, { schema });
} else if (strictDatabaseRequired) {
  throw new Error(
    '[MangaToon] FATAL: DATABASE_URL (Neon PostgreSQL) must be configured in preview/staging/production. Mock API fallback is disabled.',
  );
} else {
  console.warn(
    '[MangaToon] DATABASE_URL not configured in development mode — using isolated mock API store.',
  );
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d?: { data?: Record<string, unknown> }) => d?.data ?? {},
    update: async (d?: { data?: Record<string, unknown> }) => d?.data ?? {},
    delete: async () => ({}),
  };
  db = new Proxy({} as DrizzleDb, {
    get: (_target, prop) =>
      prop === 'query' ? new Proxy({}, { get: () => noOp }) : async () => [],
  });
}

export async function verifyDatabaseConnection(): Promise<boolean> {
  if (!isDatabaseConfigured) return false;
  await db.execute(sql`SELECT 1`);
  return true;
}

export { db };
