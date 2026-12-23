#!/usr/bin/env node
/**
 * MangaToon Vercel Deployment Smoke-Test Script
 *
 * Usage:
 *   node scripts/verify-staging.mjs https://<your-preview>.vercel.app --require-cloud
 *   node scripts/verify-staging.mjs https://<your-prod>.vercel.app --require-cloud --require-admin
 *
 * Never prints secrets, tokens, or credentials.
 */
import assert from 'node:assert/strict';

const args = process.argv.slice(2);
const baseUrl = (args.find((a) => !a.startsWith('--')) || '').replace(/\/+$/, '');
const requireCloud = args.includes('--require-cloud');
const requireAdminInitialized = args.includes('--require-admin');

if (!baseUrl) {
  console.error('Usage: node scripts/verify-staging.mjs <BASE_URL> [--require-cloud] [--require-admin]');
  process.exit(2);
}

async function request(pathname, opts = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, opts);
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, body };
}

async function run() {
  console.log(`Running MangaToon Vercel smoke test against ${baseUrl} ...`);

  // 1. Health & Runtime Readiness
  const health = await request('/api/health');
  assert.equal(health.status, 200, `Expected 200 from /api/health, got ${health.status}`);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.database, 'connected', 'Neon PostgreSQL must be connected');
  console.log(
    `[PASS] 1. /api/health (env=${health.body.environment}, runtime=${health.body.runtime}, db=${health.body.databaseProvider}, imageMode=${health.body.imageMode}, setupTokenConfigured=${health.body.setupTokenConfigured}, adminInitialized=${health.body.adminInitialized})`,
  );

  if (requireCloud) {
    assert.equal(
      health.body.databaseProvider,
      'neon-postgresql',
      'databaseProvider must be neon-postgresql on Vercel',
    );
    assert.equal(
      health.body.setupTokenConfigured,
      true,
      'ADMIN_SETUP_TOKEN must be configured in Vercel Environment Variables',
    );
    assert.equal(health.body.imageMode, 'external-url');
    console.log('[PASS] 1b. Vercel production runtime checks (Neon + ADMIN_SETUP_TOKEN + external-url) verified');
  }

  // 2. Auth Setup Status (no secret leakage)
  const authStatus = await request('/api/auth/status');
  assert.equal(authStatus.status, 200);
  assert.equal('setupToken' in authStatus.body, false, 'Setup token must never be exposed');
  assert.equal(
    authStatus.body.bootstrapAvailable,
    !authStatus.body.hasAdmin,
    'bootstrapAvailable must strictly equal !hasAdmin',
  );
  if (requireAdminInitialized) {
    assert.equal(authStatus.body.hasAdmin, true, 'First admin must be claimed before production');
    assert.equal(authStatus.body.bootstrapAvailable, false, 'Setup Admin must be permanently locked');
  }
  console.log(
    `[PASS] 2. /api/auth/status (hasAdmin=${authStatus.body.hasAdmin}, bootstrapAvailable=${authStatus.body.bootstrapAvailable})`,
  );

  // 3. Public Catalog, Genres, SPA Routing & Demo SVG
  const home = await request('/api/home');
  assert.equal(home.status, 200);
  assert.ok(Array.isArray(home.body.genres) && home.body.genres.length > 0, 'Genres must load');

  const genres = await request('/api/genres');
  assert.equal(genres.status, 200);

  const nestedSpa = await fetch(`${baseUrl}/genres`);
  assert.equal(nestedSpa.status, 200, 'Nested SPA route /genres must not 404');
  assert.ok((nestedSpa.headers.get('content-type') || '').includes('text/html'));
  console.log('[PASS] 3. Catalog APIs and nested SPA route verified');

  // 4. Security Guards (401 unauthenticated, SQLi, Security Headers)
  assert.equal((await request('/api/admin/overview')).status, 401);
  assert.equal((await request('/api/bookmarks')).status, 401);
  const sqli = await request(`/api/mangas?q=${encodeURIComponent("' OR 1=1--")}`);
  assert.equal(sqli.status, 200);
  assert.equal(sqli.body.items.length, 0);

  const rootPage = await fetch(`${baseUrl}/`);
  assert.equal(rootPage.status, 200);
  assert.equal(rootPage.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(rootPage.headers.get('x-powered-by'), null);
  console.log('[PASS] 4. Security guards (401, SQLi, headers) verified');

  console.log('ALL VERCEL SMOKE TESTS PASSED!');
}

run().catch((err) => {
  console.error('[FAIL] Vercel smoke test failed:', err.message);
  process.exit(1);
});
