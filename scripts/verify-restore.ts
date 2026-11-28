/*
 * npm run db:verify-restore [-- --fingerprint] [-- --expect <fingerprint.json>]
 *
 * B8 restore drill (docs/backend/database-hardening.md §6): checks a restored database before any
 * traffic reaches it (src/server/restore-check.ts): collections, indexes incl. the audit TTL,
 * validators, every encrypted value opening with DATA_ENCRYPTION_KEY, no overbooked product.
 * `--fingerprint` prints the per-collection count + id hash to save before a drill; `--expect`
 * compares against such a file. Read only (bv_reports). Exits 1 on any failed check.
 */
import { readFileSync } from 'node:fs';
import '@/models';
import { connectDb, disconnectDb } from '@/server/db';
import { databaseFingerprint, verifyDatabase, type Fingerprint } from '@/server/restore-check';

async function main() {
  await connectDb();
  if (process.argv.includes('--fingerprint')) {
    console.log(JSON.stringify(await databaseFingerprint(), null, 2));
    return;
  }
  const i = process.argv.indexOf('--expect');
  const expect = i > 0 ? (JSON.parse(readFileSync(process.argv[i + 1]!, 'utf8')) as Fingerprint) : undefined;
  const { ok, checks } = await verifyDatabase({ expect });
  for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  console.log(ok ? 'Restore verified.' : 'Restore check FAILED.');
  if (!ok) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
