// Concatenate the same ordered, transactional SQL for the Supabase editor
// and our integration tests. Only a fresh setup seeds demo inventory.
import { readFileSync } from 'node:fs';

const mode = process.argv[2];
if (!['setup', 'upgrade'].includes(mode)) throw new Error('Expected setup or upgrade');

const files = [
  ...(mode === 'setup' ? ['schema', 'recommender-schema', 'recommender-seed'] : []),
  'recommender-rpc',
  'add-item-requests-table',
  'add-size-options-rpc',
  'add-fitting-room-carts',
  'add-attendant-queue',
  'add-dwell-time-rpc',
  'add-insights-aggregates',
  'add-retention-policy',
];

console.log('begin;');
for (const file of files) {
  const path = new URL(`../supabase/${file}.sql`, import.meta.url);
  console.log(`\n-- ${file}.sql\n${readFileSync(path, 'utf8')}`);
}
console.log("notify pgrst, 'reload schema';\ncommit;");
