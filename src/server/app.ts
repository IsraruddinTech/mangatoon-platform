import express from 'express';
import { and, count, eq, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, verifyDatabaseConnection } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { createMockApiRouter } from './mockApi.ts';
import authRoutes from './routes/auth.ts';
import comicRoutes from './routes/comics.ts';
import bookmarkRoutes from './routes/bookmarks.ts';
import adminRoutes from './routes/admin.ts';
import userFeaturesRoutes from './routes/userFeatures.ts';
import { renderDemoComicPageSvg, renderDemoCoverSvg } from './demoPages.ts';
import { handleMangaDexCoverProxy } from './coverProxy.ts';
import { getAdminSetupToken, isSmtpConfigured } from '../utils/crypto.ts';
import { resolveDatabaseUrl, resolveDataMode } from '../utils/dbGuard.ts';
import { importCuratedRealCatalog } from './catalogImporter.ts';
import { CURATED_TARGET_CATALOG } from '../utils/catalogMapper.ts';

/**
 * Shared Express application factory used by BOTH:
 * - Vercel Serverless Function entry point (`api/index.ts`)
 * - Local / AI Studio development server (`server.ts`)
 *
 * Does NOT call `app.listen()`.
 */
export async function createExpressApp(): Promise<express.Express> {
  const dataMode = resolveDataMode(process.env);
  const IS_PROD = dataMode.appEnv === 'production';
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const imgSrcOrigins = [
    "'self'",
    'data:',
    'blob:',
    'https:',
  ];
  const htmlCspHeader = `img-src ${imgSrcOrigins.join(' ')}; object-src 'none'; base-uri 'self';`;

  // Security headers (iframe-compatible)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', htmlCspHeader);
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Original copyright-free SVG demo cover & comic chapter pages
  app.get('/api/demo-pages/:slug/cover.svg', (req, res) => {
    const slug = String(req.params['slug'] ?? '').replace(/[^a-z0-9-]/gi, '');
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(renderDemoCoverSvg(slug));
  });

  app.get('/api/demo-pages/:slug/:chapter/:page.svg', (req, res) => {
    const slug = String(req.params['slug'] ?? '').replace(/[^a-z0-9-]/gi, '');
    const chapter = Math.max(1, Number.parseInt(String(req.params['chapter'] ?? '1'), 10) || 1);
    const page = Math.max(1, Number.parseInt(String(req.params['page'] ?? '1'), 10) || 1);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(renderDemoComicPageSvg(slug, chapter, page));
  });

  // SEO: robots.txt & dynamic sitemap.xml
  app.get('/robots.txt', (req, res) => {
    const baseUrl = (process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /library',
        'Disallow: /profile',
        'Disallow: /auth',
        'Disallow: /api/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', async (req, res) => {
    const baseUrl = (process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const escapeXml = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const entries: Array<{ loc: string; lastmod?: string }> = [
      { loc: `${baseUrl}/` },
      { loc: `${baseUrl}/explore` },
      { loc: `${baseUrl}/genres` },
    ];
    let sourceHeader = 'core-only-no-db';

    if (isDatabaseConfigured) {
      try {
        const { mangas: mangasTable } = await import('../db/schema.ts');
        const rows = await db
          .select({ slug: mangasTable.slug, updatedAt: mangasTable.updatedAt })
          .from(mangasTable)
          .where(and(eq(mangasTable.isPublished, true), eq(mangasTable.importStatus, 'APPROVED')));
        const seen = new Set<string>();
        for (const r of rows) {
          if (!r.slug || seen.has(r.slug)) continue;
          seen.add(r.slug);
          entries.push({
            loc: `${baseUrl}/comic/${encodeURIComponent(r.slug)}`,
            lastmod:
              r.updatedAt instanceof Date && !Number.isNaN(r.updatedAt.getTime())
                ? r.updatedAt.toISOString().split('T')[0]
                : undefined,
          });
        }
        sourceHeader = 'neon-postgresql';
      } catch (err) {
        console.error('Dynamic sitemap query failed:', (err as Error)?.message);
        sourceHeader = 'db-error-core-only';
      }
    }

    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      entries
        .map((e) =>
          e.lastmod
            ? `  <url><loc>${escapeXml(e.loc)}</loc><lastmod>${e.lastmod}</lastmod></url>`
            : `  <url><loc>${escapeXml(e.loc)}</loc></url>`,
        )
        .join('\n') +
      '\n</urlset>';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('X-Sitemap-Source', sourceHeader);
    res.send(xml);
  });

  // SSRF-safe proxy for MangaDex covers (uploads.mangadex.org blocks browser UAs with 403)
  app.get('/api/images/mangadex-cover/:mangaId/:fileName', handleMangaDexCoverProxy);

  if (dataMode.strictDatabaseRequired && !dataMode.databaseConfigured) {
    throw new Error(
      `[MangaToon] FATAL (${dataMode.appEnv}): DATABASE_URL (Neon PostgreSQL) is required. Silent fallback to mockApi is disabled.`,
    );
  }

  if (!dataMode.databaseConfigured) {
    if (!dataMode.allowMockFallback) {
      throw new Error(
        '[MangaToon] FATAL: DATABASE_URL is not configured and mock API fallback is disabled (ALLOW_MOCK_API=false).',
      );
    }
    console.warn(
      `[MangaToon] WARNING (${dataMode.appEnv}): DATABASE_URL not set — running with isolated development mock API store.`,
    );
    app.use('/api', (_req, res, next) => {
      res.setHeader('X-MangaToon-Data-Mode', 'mock-dev');
      next();
    });
    app.use('/api', createMockApiRouter(false));
  } else {
    try {
      await verifyDatabaseConnection();
      console.log(
        `[MangaToon] Connected to Neon PostgreSQL (${dataMode.appEnv}) — SELECT 1 succeeded.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown connection failure';
      if (dataMode.strictDatabaseRequired) {
        throw new Error(
          `[MangaToon] FATAL (${dataMode.appEnv}): PostgreSQL connectivity check failed (SELECT 1): ${msg}`,
        );
      }
      console.error(`[MangaToon] ERROR: PostgreSQL connectivity check failed: ${msg}`);
    }

    app.use('/api', (_req, res, next) => {
      res.setHeader('X-MangaToon-Data-Mode', 'neon-postgresql');
      next();
    });

    // TEMPORARY staging-only catalog importer. Remove immediately after one successful run.
    const stagingDbHost = (() => {
      try {
        return new URL(resolveDatabaseUrl()).hostname;
      } catch {
        return '';
      }
    })();
    if (
      dataMode.appEnv === 'staging' &&
      process.env['VERCEL_ENV'] === 'preview' &&
      process.env['VERCEL_GIT_COMMIT_REF'] === 'feat/homepage-reference-design' &&
      stagingDbHost.startsWith('ep-orange-heart-biwaaey5-pooler.')
    ) {
      app.get('/api/_internal/import-curated-staging-catalog', async (req, res) => {
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        if (req.query['confirm'] !== 'IMPORT_18_CURATED_MANGADEX_TO_STAGING_ONLY') {
          res.status(400).json({ error: 'Confirmation marker missing.' });
          return;
        }
        const start = Math.max(0, Number.parseInt(String(req.query['start'] ?? '0'), 10) || 0);
        const batchSize = 3;
        const targets = CURATED_TARGET_CATALOG.slice(start, start + batchSize);
        if (targets.length === 0) {
          res.status(400).json({ error: 'No catalog targets in requested batch.' });
          return;
        }
        try {
          const summary = await importCuratedRealCatalog({
            includePublicDomainShowcase: false,
            hideDemoAfterSuccess: false,
            skipChapters: true,
            targets,
            actorName: 'One-time staging catalog import',
          });
          res.json({ start, batchSize: targets.length, totalTargets: CURATED_TARGET_CATALOG.length, summary });
        } catch (error) {
          console.error('Staging catalog import failed:', error);
          res.status(500).json({ error: 'Staging catalog import failed.' });
        }
      });
    }

    app.get('/api/health', async (_req, res) => {
      try {
        await db.execute(sql`SELECT 1`);
        const [{ value: adminCount }] = await db
          .select({ value: count() })
          .from(users)
          .where(eq(users.role, 'ADMIN'));

        res.json({
          status: 'ok',
          environment: dataMode.appEnv,
          runtime: process.env['VERCEL'] === '1' ? 'vercel-function' : 'node-express',
          database: 'connected',
          databaseProvider: 'neon-postgresql',
          imageMode: 'external-url',
          adminInitialized: adminCount > 0,
          setupTokenConfigured: getAdminSetupToken().length > 0,
          smtpConfigured: isSmtpConfigured(),
        });
      } catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({
          status: 'error',
          environment: IS_PROD ? 'production' : dataMode.appEnv,
          database: 'disconnected',
        });
      }
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/bookmarks', bookmarkRoutes);
    app.use('/api/admin', adminRoutes);
    app.use('/api', userFeaturesRoutes);
    app.use('/api', comicRoutes);
  }

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Global sanitized error handler
  app.use(
    (
      err: Error & { statusCode?: number; status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err.statusCode === 400 || err.status === 400) {
        res.status(400).json({ error: err.message || 'Permintaan tidak valid.' });
        return;
      }
      console.error('Unhandled server error:', err);
      res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
    },
  );

  return app;
}
