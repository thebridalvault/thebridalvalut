/*
 * npm run db:rotate-data-key [-- --dry-run]
 *
 * B8 (docs/backend/key-rotation.md §2): re-seals every encrypted value on the previous
 * DATA_ENCRYPTION_KEY with the current one and rewrites the blind indexes. Run it after deploying
 * DATA_ENCRYPTION_KEY (new), DATA_ENCRYPTION_KEY_VERSION (old + 1) and DATA_ENCRYPTION_KEY_PREVIOUS
 * (old). Safe to stop and run again; exits 1 until nothing is left on the old key. `--dry-run`
 * counts what would change. Connects as bv_app (it only updates customers and wishlists).
 */
import '@/models';
import { connectDb, disconnectDb } from '@/server/db';
import { requireEnv } from '@/server/env';
import { rotateDataKey } from '@/server/key-rotation';

async function main() {
  requireEnv('DATA_ENCRYPTION_KEY');
  await connectDb();
  const dryRun = process.argv.includes('--dry-run');
  const report = await rotateDataKey({ dryRun, log: (line) => console.log(line) });
  console.log(JSON.stringify({ dryRun, ...report }));
  if (!dryRun && (report.remaining > 0 || report.failed > 0 || report.changedMeanwhile > 0)) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
