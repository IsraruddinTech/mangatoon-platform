import 'dotenv/config';
import { importCuratedRealCatalog } from '../src/server/catalogImporter.ts';

async function main() {
  console.log('Starting verified real comic catalog import (MangaDex API + Smithsonian CC0)...');
  const summary = await importCuratedRealCatalog({
    includePublicDomainShowcase: true,
    hideDemoAfterSuccess: true,
    actorName: 'Catalog Importer CLI',
  });

  console.log(JSON.stringify(summary, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
