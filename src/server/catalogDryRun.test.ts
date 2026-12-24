import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { db } from '../db/index.ts';
import { importCuratedRealCatalog, upsertSmithsonianHokusaiCC0 } from './catalogImporter.ts';

async function withPoisonedDbWrites<T>(fn: () => Promise<T>): Promise<T> {
  const mutableDb = db as unknown as Record<string, unknown>;
  const origTransaction = mutableDb['transaction'];
  const origInsert = mutableDb['insert'];
  const origUpdate = mutableDb['update'];
  const origDelete = mutableDb['delete'];

  const forbid = (op: string) => () => {
    throw new Error(`FORBIDDEN DB WRITE during dry-run: ${op}`);
  };

  mutableDb['transaction'] = forbid('transaction');
  mutableDb['insert'] = forbid('insert');
  mutableDb['update'] = forbid('update');
  mutableDb['delete'] = forbid('delete');

  try {
    return await fn();
  } finally {
    mutableDb['transaction'] = origTransaction;
    mutableDb['insert'] = origInsert;
    mutableDb['update'] = origUpdate;
    mutableDb['delete'] = origDelete;
  }
}

test('importCuratedRealCatalog({ dryRun: true }) performs zero DB writes, emits WOULD_IMPORT, and skips Hokusai CC0 by default', async () => {
  await withPoisonedDbWrites(async () => {
    const summary = await importCuratedRealCatalog({ dryRun: true });
    assert.equal(summary.dryRun, true);
    assert.equal(summary.writesPerformed, 0);
    assert.equal(summary.wouldImportCount, 18);
    assert.equal(summary.succeededCount, 0);
    assert.equal(summary.hiddenDemoCount, 0);
    assert.equal(summary.publicDomainItem, null);
    assert.equal(summary.results.length, 18);
    for (const item of summary.results) {
      assert.equal(item.status, 'WOULD_IMPORT');
      assert.equal(item.chaptersImported, 0);
    }
  });
});

test('upsertSmithsonianHokusaiCC0({ dryRun: true }) and importCuratedRealCatalog({ dryRun: true, includePublicDomainShowcase: true }) perform zero DB writes and emit WOULD_IMPORT', async () => {
  await withPoisonedDbWrites(async () => {
    const hokusai = await upsertSmithsonianHokusaiCC0({ dryRun: true });
    assert.equal(hokusai.status, 'WOULD_IMPORT');
    assert.equal(hokusai.chaptersImported, 0);

    const summary = await importCuratedRealCatalog({
      dryRun: true,
      includePublicDomainShowcase: true,
    });
    assert.equal(summary.writesPerformed, 0);
    assert.ok(summary.publicDomainItem);
    assert.equal(summary.publicDomainItem.status, 'WOULD_IMPORT');
    assert.equal(summary.publicDomainItem.chaptersImported, 0);
  });
});

test('CLI scripts/import-real-catalog.ts --dry-run reports WOULD_IMPORT, zero writes, and no auto-Hokusai', () => {
  const stdout = execFileSync(
    process.execPath,
    ['./node_modules/tsx/dist/cli.mjs', 'scripts/import-real-catalog.ts', '--dry-run'],
    { encoding: 'utf8' },
  );
  assert.equal(stdout.includes('"IMPORTED"'), false);
  const jsonMatch = stdout.match(/\{[\s\S]*\n\}/);
  assert.ok(jsonMatch, 'Expected JSON payload in CLI dry-run output');
  const parsed = JSON.parse(jsonMatch[0]) as {
    dryRun: boolean;
    writesPerformed: number;
    totalTargets: number;
    publicDomainItem: unknown;
    titles: Array<{ status: string }>;
  };
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.writesPerformed, 0);
  assert.equal(parsed.totalTargets, 18);
  assert.equal(parsed.publicDomainItem, null);
  assert.ok(parsed.titles.every((t) => t.status === 'WOULD_IMPORT'));
});

test('CLI scripts/import-real-catalog.ts --dry-run --include-cc0 reports Hokusai as WOULD_IMPORT (never IMPORTED)', () => {
  const stdout = execFileSync(
    process.execPath,
    ['./node_modules/tsx/dist/cli.mjs', 'scripts/import-real-catalog.ts', '--dry-run', '--include-cc0'],
    { encoding: 'utf8' },
  );
  assert.equal(stdout.includes('"IMPORTED"'), false);
  const jsonMatch = stdout.match(/\{[\s\S]*\n\}/);
  assert.ok(jsonMatch);
  const parsed = JSON.parse(jsonMatch[0]) as {
    writesPerformed: number;
    publicDomainItem: { status: string } | null;
  };
  assert.equal(parsed.writesPerformed, 0);
  assert.equal(parsed.publicDomainItem?.status, 'WOULD_IMPORT');
});
