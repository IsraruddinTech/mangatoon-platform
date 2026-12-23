import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { isDatabaseConfiguredFromEnv, isStrictDatabaseRequired } from '../utils/dbGuard.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = isDatabaseConfiguredFromEnv(process.env);
export const strictDatabaseRequired = isStrictDatabaseRequired(process.env);

export const createPool = () => {
  if (!isDatabaseConfigured) {
    return null;
  }
  if (!global._postgresPool) {
    const useSsl = (process.env['SQL_SSL'] || '').trim().toLowerCase() === 'true';
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ssl: useSsl ? { rejectUnauthorized: true } : false,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err.message);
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
    '[MangaToon] FATAL: SQL_HOST, SQL_DB_NAME, and SQL_USER must be configured in staging/production. Mock API fallback is disabled.',
  );
} else {
  console.warn(
    '[MangaToon] Database not configured in development mode — using isolated mock API store.',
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
