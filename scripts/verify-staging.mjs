#!/usr/bin/env node
/**
 * MangaToon Staging & Cloud Readiness Smoke-Test Script
 *
 * Usage:
 *   node scripts/verify-staging.mjs http://localhost:3000
 *   node scripts/verify-staging.mjs https://mangatoon-staging-xxxx.asia-southeast1.run.app --require-cloud
 *
 * Never prints secrets, tokens, or passcodes.
 */
import assert from 'node:assert/strict';

const args = process.argv.slice(2);
const baseUrl = (args.find((a) => !a.startsWith('--')) || 'http://localhost:3000').replace(/\/+$/, '');
const requireCloud = args.includes('--require-cloud');
const requireAdminInitialized = args.includes('--require-admin');

async function request(pathname, opts = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, opts);
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, body };
}

async function run() {
  console.log(`Running MangaToon staging smoke test against ${baseUrl} ...`);

  // 1. Health & Runtime Readiness
  const health = await request('/api/health');
  assert.equal(health.status, 200, `Expected 200 from /api/health, got ${health.status}`);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.database, 'connected', 'Cloud SQL PostgreSQL must be connected');
  console.log(
    `[PASS] 1. /api/health (env=${health.body.environment}, db=${health.body.database}, storage=${health.body.storageProvider}, sessionSecretConfigured=${health.body.sessionSecretConfigured}, adminInitialized=${health.body.adminInitialized})`,
  );

  if (requireCloud) {
    assert.equal(
      health.body.sessionSecretConfigured,
      true,
      'SESSION_SECRET must be configured in Cloud Run runtime secrets',
    );
    assert.equal(
      health.body.storageProvider,
      'gcs',
      'GCS_BUCKET_NAME must be configured so storageProvider is gcs',
    );
    console.log('[PASS] 1b. Cloud production runtime requirements (SESSION_SECRET + GCS) verified');
  }

  // 2. Auth Bootstrap Status (no secret leakage)
  const authStatus = await request('/api/auth/status');
  assert.equal(authStatus.status, 200);
  assert.equal('passcode' in authStatus.body, false, 'Passcode must never be exposed');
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

  // 3. Public Catalog, Explore, Detail, Reader & Demo Pages
  const home = await request('/api/home');
  assert.equal(home.status, 200);
  assert.ok(Array.isArray(home.body.trending) && home.body.trending.length > 0, 'Homepage trending must load');
  assert.ok(Array.isArray(home.body.genres) && home.body.genres.length > 0, 'Genres must load');

  const explore = await request('/api/mangas?q=Crimson&sort=popular');
  assert.equal(explore.status, 200);
  assert.ok(explore.body.items.some((m) => m.slug === 'crimson-eclipse'));

  const detail = await request('/api/mangas/crimson-eclipse');
  assert.equal(detail.status, 200);
  assert.ok(detail.body.chapters.length > 0, 'Comic must have chapters');
  const firstChapId = detail.body.chapters[detail.body.chapters.length - 1].id;

  const reader = await request(`/api/mangas/crimson-eclipse/chapters/${firstChapId}`);
  assert.equal(reader.status, 200);
  assert.ok(reader.body.pages.length > 0, 'Chapter must have readable pages');

  const demoSvg = await fetch(`${baseUrl}/api/demo-pages/crimson-eclipse/1/1.svg`);
  assert.equal(demoSvg.status, 200);
  assert.ok((demoSvg.headers.get('content-type') || '').includes('image/svg+xml'));
  console.log('[PASS] 3. Homepage, Explore, Detail, Reader & Demo SVG assets verified');

  // 4. Security Guards (401 unauthenticated, SQLi, Path Traversal, Security Headers)
  assert.equal((await request('/api/admin/overview')).status, 401);
  assert.equal((await request('/api/bookmarks')).status, 401);
  const sqli = await request(`/api/mangas?q=${encodeURIComponent("' OR 1=1--")}`);
  assert.equal(sqli.status, 200);
  assert.equal(sqli.body.items.length, 0);
  assert.equal((await fetch(`${baseUrl}/uploads/..%2Fpackage.json`)).status, 404);

  const rootPage = await fetch(`${baseUrl}/`);
  assert.equal(rootPage.status, 200);
  assert.equal(rootPage.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(rootPage.headers.get('x-powered-by'), null);
  console.log('[PASS] 4. Security guards (401, SQLi, path traversal, headers) verified');

  console.log('ALL STAGING SMOKE TESTS PASSED!');
}

run().catch((err) => {
  console.error('[FAIL] Staging smoke test failed:', err.message);
  process.exit(1);
});
