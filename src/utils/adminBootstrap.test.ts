import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAdminBootstrapEnv } from '../server/adminBootstrap.ts';
import { buildCatalogDryRunReport } from './catalogMapper.ts';

test('validateAdminBootstrapEnv rejects missing, invalid, and weak credentials without leaking secrets', () => {
  const missing = validateAdminBootstrapEnv({});
  assert.equal(missing.valid, false);
  assert.equal(missing.sanitized, undefined);
  assert.ok(missing.errors.length >= 2);

  const weakPwd = 'weak';
  const weak = validateAdminBootstrapEnv({
    SUPER_ADMIN_EMAIL: 'bad-email',
    SUPER_ADMIN_PASSWORD: weakPwd,
    SUPER_ADMIN_NAME: 'A',
  });
  assert.equal(weak.valid, false);
  assert.equal(weak.errors.join(' ').includes(weakPwd), false);
});

test('validateAdminBootstrapEnv accepts valid credentials and assigns actual ADMIN role', () => {
  const secret = 'SuperSecure2026';
  const ok = validateAdminBootstrapEnv({
    SUPER_ADMIN_EMAIL: 'Admin@MangaToon.Test ',
    SUPER_ADMIN_PASSWORD: secret,
    SUPER_ADMIN_NAME: '  Super Admin Utama  ',
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.sanitized, {
    name: 'Super Admin Utama',
    email: 'admin@mangatoon.test',
    role: 'ADMIN',
  });
  assert.equal(JSON.stringify(ok.sanitized).includes(secret), false);
});

test('buildCatalogDryRunReport verifies exact 18 target comics (6 Manga, 6 Manhwa, 6 Manhua)', () => {
  const report = buildCatalogDryRunReport();
  assert.equal(report.totalTargets, 18);
  assert.deepEqual(report.byType, { Manga: 6, Manhwa: 6, Manhua: 6 });
  assert.deepEqual(report.invalidIds, []);
  assert.deepEqual(report.duplicateIds, []);
  assert.deepEqual(report.duplicateTitles, []);
  assert.deepEqual(report.nonCanonicalGenres, []);
});
