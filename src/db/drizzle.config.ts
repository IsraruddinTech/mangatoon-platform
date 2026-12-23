import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveMigrationDatabaseUrl } from '../utils/dbGuard.ts';

dotenv.config();

const migrationUrl = resolveMigrationDatabaseUrl(process.env);
if (!migrationUrl) {
  throw new Error(
    'DATABASE_URL_UNPOOLED or DATABASE_URL must be set in environment variables to run Drizzle Kit.',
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
