/*
 * npm run db:encrypt-customers [-- --dry-run]
 *
 * B4 migration (D-296): encrypts customer phone, email, address and ID-proof storage keys written
 * before B4, adds the blind indexes and removes the plaintext (incl. the old `phoneKey`). Safe to
 * run again and to stop half-way: each customer is one atomic update, and finished customers no
 * longer match. Build the B4 indexes first (`npm run db:indexes`), so the unique phone index
 * exists; `--dry-run` only counts. Needs MONGODB_URI, DATA_ENCRYPTION_KEY (and HASH_PEPPER in production).
 */
import '@/models';
import { encryptLegacyCustomers, plaintextCustomerCount } from '@/server/customer-migration';
import { connectDb, disconnectDb } from '@/server/db';
import { requireEnv } from '@/server/env';

async function main() {
  requireEnv('DATA_ENCRYPTION_KEY');
  await connectDb();
  const dryRun = process.argv.includes('--dry-run');
  const report = await encryptLegacyCustomers({ dryRun, log: (line) => console.log(line) });
  console.log(JSON.stringify({ dryRun, ...report, plaintextLeft: dryRun ? report.pending : await plaintextCustomerCount() }));
  if (!dryRun && (await plaintextCustomerCount()) > 0) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
