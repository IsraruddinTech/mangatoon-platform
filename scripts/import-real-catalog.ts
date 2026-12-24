#!/usr/bin/env tsx
/**
 * Idempotent curated real comic catalog importer for MangaToon (Neon PostgreSQL).
 *
 * Defaults safely to --dry-run (zero database writes).
 *
 * Usage:
 *   npx tsx scripts/import-real-catalog.ts --dry-run
 *   npx tsx scripts/import-real-catalog.ts --apply
 *   npx tsx scripts/import-real-catalog.ts --apply --skip-chapters
 *   npx tsx scripts/import-real-catalog.ts --apply --include-cc0
 *
 * Flags:
 *   --dry-run        Validate the 18 curated targets offline without touching the DB (default)
 *   --apply          Execute idempotent import into PostgreSQL (requires DATABASE_URL)
 *   --skip-chapters  Import metadata, covers, and genre relations only (0 chapter rows)
 *   --include-cc0    Also import Hokusai Manga Vol. 14 (Smithsonian CC0 Public Domain)
 *   --hide-demo      Hide legacy demo slugs after successful import (off by default on fresh DB)
 */
import 'dotenv/config';
import { buildCatalogDryRunReport } from '../src/utils/catalogMapper.ts';
import { resolveDatabaseUrl } from '../src/utils/dbGuard.ts';

const args = new Set(process.argv.slice(2));
const shouldApply = args.has('--apply');
const isDryRun = !shouldApply || args.has('--dry-run');
const skipChapters = args.has('--skip-chapters');
const includePublicDomainShowcase = args.has('--include-cc0');
const hideDemoAfterSuccess = args.has('--hide-demo');

async function main() {
  const modeLabel = isDryRun ? 'DRY-RUN' : 'APPLY';
  console.log(`[CATALOG-IMPORT] Mode: ${modeLabel}`);
  console.log(
    `[CATALOG-IMPORT] Options: skipChapters=${skipChapters}, includeCC0=${includePublicDomainShowcase}, hideDemo=${hideDemoAfterSuccess}`,
  );

  const plan = buildCatalogDryRunReport();
  const publicDomainItem = includePublicDomainShowcase
    ? {
        targetTitle: 'Hokusai Manga (Vol. 14 — CC0 Public Domain)',
        status: 'WOULD_IMPORT' as const,
        sourceProvider: 'smithsonian_cc0' as const,
        externalId: 'denshinkaishuhov14katsa',
      }
    : null;

  console.log(
    JSON.stringify(
      {
        mode: modeLabel,
        dryRun: isDryRun,
        writesPerformed: isDryRun ? 0 : undefined,
        totalTargets: plan.totalTargets,
        byType: plan.byType,
        invalidIds: plan.invalidIds,
        duplicateIds: plan.duplicateIds,
        duplicateTitles: plan.duplicateTitles,
        nonCanonicalGenres: plan.nonCanonicalGenres,
        publicDomainItem,
        titles: plan.items.map((item) => ({
          status: isDryRun ? ('WOULD_IMPORT' as const) : ('PENDING' as const),
          title:
            item.targetTitle === 'Omniscient Reader'
              ? "Omniscient Reader (Omniscient Reader's Viewpoint)"
              : item.targetTitle,
          type: item.expectedType,
          lang: item.expectedLang,
          mangadexId: item.mangadexId,
          coverSource: item.coverSource,
          genres: item.genres,
        })),
      },
      null,
      2,
    ),
  );

  if (
    plan.invalidIds.length > 0 ||
    plan.duplicateIds.length > 0 ||
    plan.duplicateTitles.length > 0 ||
    plan.nonCanonicalGenres.length > 0
  ) {
    console.error('[FAIL] Validasi katalog target gagal. Periksa daftar error di atas.');
    process.exit(1);
  }

  if (isDryRun) {
    console.log(
      '[PASS] Dry-run katalog selesai: 18 judul (6 Manga, 6 Manhwa, 6 Manhua) berstatus WOULD_IMPORT. 0 operasi INSERT/UPDATE/DELETE dijalankan.',
    );
    return;
  }

  const dbUrl = resolveDatabaseUrl(process.env);
  if (!dbUrl) {
    console.error(
      '[FAIL] DATABASE_URL wajib tersedia untuk mode --apply. Mock API tidak digunakan.',
    );
    process.exit(2);
  }

  const { createPool } = await import('../src/db/index.ts');
  const { importCuratedRealCatalog } = await import('../src/server/catalogImporter.ts');
  const pool = createPool();

  try {
    console.log('[APPLY] Memulai import idempotent metadata terverifikasi (MangaDex API)...');
    const summary = await importCuratedRealCatalog({
      includePublicDomainShowcase,
      hideDemoAfterSuccess,
      skipChapters,
      actorName: 'Catalog Importer CLI',
    });

    console.log(JSON.stringify(summary, null, 2));
    console.log(
      `[PASS] Import selesai: ${summary.succeededCount}/${plan.totalTargets} judul MangaDex diproses secara idempotent.`,
    );
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main().catch((err) => {
  console.error('[FAIL] Import failed:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
