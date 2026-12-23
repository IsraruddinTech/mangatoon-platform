import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { and, count, eq, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db, isDatabaseConfigured, verifyDatabaseConnection } from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import { createMockApiRouter } from './src/server/mockApi.ts';
import authRoutes from './src/server/routes/auth.ts';
import comicRoutes from './src/server/routes/comics.ts';
import bookmarkRoutes from './src/server/routes/bookmarks.ts';
import adminRoutes from './src/server/routes/admin.ts';
import userFeaturesRoutes from './src/server/routes/userFeatures.ts';
import { renderDemoComicPageSvg, renderDemoCoverSvg } from './src/server/demoPages.ts';
import { handleMangaDexCoverProxy } from './src/server/coverProxy.ts';
import { getSessionSecretStatus } from './src/utils/crypto.ts';
import { resolveDataMode } from './src/utils/dbGuard.ts';
import { getStorageConfigSummary, imageStorage } from './src/utils/storage.ts';

const PORT = Number(process.env['PORT'] || 3000);
const dataMode = resolveDataMode(process.env);
const IS_PROD = dataMode.appEnv === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const sessionStatus = getSessionSecretStatus();
  const storageStatus = getStorageConfigSummary();
  if (IS_PROD && !sessionStatus.persistent) {
    console.warn(
      '[MangaToon] WARNING: SESSION_SECRET is not set in environment secrets; using an ephemeral per-instance key.',
    );
  } else if (sessionStatus.configured && !sessionStatus.meetsMinEntropy) {
    console.warn(
      '[MangaToon] WARNING: SESSION_SECRET is shorter than the recommended 32-character minimum.',
    );
  }
  if (IS_PROD && storageStatus.provider === 'local') {
    console.warn(
      '[MangaToon] WARNING: GCS_BUCKET_NAME is not configured; uploads are using ephemeral local disk storage.',
    );
  }

  // Build strict, non-wildcard image allowlist for HTML responses
  const imgSrcOrigins = [
    "'self'",
    'data:',
    'blob:',
    'https://uploads.mangadex.org',
    'https://dw9to29mmj727.cloudfront.net',
    'https://library.si.edu',
    'https://iiif.archive.org',
    'https://storage.googleapis.com',
  ];
  const gcsPublicBase = (process.env['GCS_PUBLIC_BASE_URL'] || '').trim();
  if (gcsPublicBase) {
    try {
      const origin = new URL(gcsPublicBase).origin;
      if (origin.startsWith('https://') && !imgSrcOrigins.includes(origin)) {
        imgSrcOrigins.push(origin);
      }
    } catch {
      // Ignore invalid GCS_PUBLIC_BASE_URL
    }
  }
  const htmlCspHeader = `img-src ${imgSrcOrigins.join(' ')}; object-src 'none'; base-uri 'self';`;

  // Security headers (iframe-compatible)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (
      req.method === 'GET' &&
      !req.path.startsWith('/api/') &&
      !req.path.startsWith('/uploads/')
    ) {
      res.setHeader('Content-Security-Policy', htmlCspHeader);
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Serve uploaded images safely via storage abstraction (Local dev or GCS production)
  app.get('/uploads/:filename', async (req, res) => {
    try {
      const filename = String(req.params['filename'] ?? '');
      const resolved = await imageStorage.readImage(filename);
      if (!resolved) {
        res.status(404).json({ error: 'Gambar tidak ditemukan.' });
        return;
      }
      res.setHeader('Content-Type', resolved.contentType);
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      resolved.stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).json({ error: 'Gambar tidak ditemukan.' });
        } else {
          res.end();
        }
      });
      resolved.stream.pipe(res);
    } catch (err) {
      console.error('Failed to stream uploaded image:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Gagal memuat gambar.' });
      }
    }
  });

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

  // SEO: robots.txt (disallows private user and admin paths) & dynamic sitemap.xml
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
    ];
    let sourceHeader = 'core-only-no-db';

    if (isDatabaseConfigured) {
      try {
        const { mangas: mangasTable } = await import('./src/db/schema.ts');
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
        sourceHeader = 'postgresql';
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

  // Strict, SSRF-safe, cached proxy for MangaDex covers (uploads.mangadex.org blocks browser UAs with 403)
  app.get('/api/images/mangadex-cover/:mangaId/:fileName', handleMangaDexCoverProxy);

  if (dataMode.strictDatabaseRequired && !dataMode.databaseConfigured) {
    throw new Error(
      `[MangaToon] FATAL (${dataMode.appEnv}): Real PostgreSQL credentials (SQL_HOST, SQL_DB_NAME, SQL_USER) are required. Silent fallback to mockApi is disabled.`,
    );
  }

  if (!dataMode.databaseConfigured) {
    if (!dataMode.allowMockFallback) {
      throw new Error(
        '[MangaToon] FATAL: Database is not configured and mock API fallback is disabled (ALLOW_MOCK_API=false).',
      );
    }
    console.warn(
      `[MangaToon] WARNING (${dataMode.appEnv}): SQL_HOST/SQL_DB_NAME/SQL_USER not set — running with isolated development mock API store.`,
    );
    app.use('/api', (_req, res, next) => {
      res.setHeader('X-MangaToon-Data-Mode', 'mock-dev');
      next();
    });
    app.use('/api', createMockApiRouter(false));
  } else {
    try {
      await verifyDatabaseConnection();
      console.log(`[MangaToon] Connected to PostgreSQL (${dataMode.appEnv}) — SELECT 1 succeeded.`);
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
      res.setHeader('X-MangaToon-Data-Mode', 'postgresql');
      next();
    });

    // Safe readiness/health check (never exposes secrets, bucket names, or credentials)
    app.get('/api/health', async (_req, res) => {
      try {
        await db.execute(sql`SELECT 1`);
        const [{ value: adminCount }] = await db
          .select({ value: count() })
          .from(users)
          .where(eq(users.role, 'ADMIN'));

        const session = getSessionSecretStatus();
        const storage = getStorageConfigSummary();
        const bootstrapPasscodeConfigured =
          (process.env['ADMIN_BOOTSTRAP_PASSCODE'] || '').trim().length > 0;

        res.json({
          status: 'ok',
          environment: IS_PROD ? 'production' : 'development',
          database: 'connected',
          sessionSecretConfigured: session.configured && session.meetsMinEntropy,
          storageProvider: storage.provider,
          adminInitialized: adminCount > 0,
          bootstrapPasscodeConfigured,
        });
      } catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({
          status: 'error',
          database: 'disconnected',
        });
      }
    });

    // API routes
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

  // Global error handler (sanitized; never leaks stack traces)
  app.use(
    (
      err: Error & { code?: string; statusCode?: number; status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Ukuran file terlalu besar. Maksimal 5 MB per gambar.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        res.status(400).json({ error: 'Jumlah atau field file unggahan melebihi batas yang diizinkan.' });
        return;
      }
      if (err.statusCode === 400 || err.status === 400) {
        res.status(400).json({ error: err.message || 'Permintaan tidak valid.' });
        return;
      }
      console.error('Unhandled server error:', err);
      res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
    },
  );

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `MangaToon server running on http://0.0.0.0:${PORT} (storage: ${storageStatus.provider})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start MangaToon server:', err);
  process.exit(1);
});
