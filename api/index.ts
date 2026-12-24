import type { IncomingMessage, ServerResponse } from 'node:http';
import { createExpressApp } from '../src/server/app.ts';

let appPromise: ReturnType<typeof createExpressApp> | null = null;

function getApp() {
  if (!appPromise) {
    appPromise = createExpressApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

/**
 * Single Vercel Serverless Function entry point hosting the entire Express `/api/*` router.
 * Reuses both the Express app instance and the Neon PostgreSQL connection pool across warm invocations.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp();
  return (app as unknown as (req: IncomingMessage, res: ServerResponse) => unknown)(req, res);
}
