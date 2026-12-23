import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveMigrationDatabaseUrl } from '../utils/dbGuard.ts';

dotenv.config();

const hasUnpooled = Boolean(
  (process.env['DATABASE_URL_UNPOOLED'] || process.env['POSTGRES_URL_NON_POOLING'] || '').trim(),
);
const migrationUrl = resolveMigrationDatabaseUrl(process.env);
if (!migrationUrl) {
  throw new Error(
    'DATABASE_URL_UNPOOLED or DATABASE_URL must be set in environment variables to run Drizzle Kit.',
  );
}
if (!hasUnpooled) {
  console.warn(
    '[MangaToon] WARNING: DATABASE_URL_UNPOOLED is not set; Drizzle Kit is falling back to DATABASE_URL. Use DATABASE_URL_UNPOOLED for Neon migrations.',
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    url: migrationUrl,
  },
  verbose: true,
});
