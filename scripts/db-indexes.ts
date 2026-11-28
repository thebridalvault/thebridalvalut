/*
 * npm run db:indexes
 *
 * Builds every model's indexes (production connects with autoIndex off, src/server/db.ts).
 * Run it after a deploy that changes a model, before switching traffic. Drops indexes a model no
 * longer declares, so review the printed diff on production first (`-- --dry-run`).
 * Also sets the collection validators on bookings and payments (B5, src/server/db-validators.ts).
 * Connects as bv_migrate (MONGODB_MIGRATE_URI, B8); the app's own bv_app user can't create indexes.
 * Any database that isn't on this machine needs MONGODB_MIGRATE_URI (go-live, D-375): the deploy
 * workflow (.github/workflows/migrate.yml) runs this on every push to main, docs/backend/deployment.md §4.
 */
import mongoose from 'mongoose';
import '@/models';
import { connectDb, disconnectDb } from '@/server/db';
import { applyCollectionValidators } from '@/server/db-validators';

const LOCAL_HOSTS = /^mongodb:\/\/(?:[^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$|\?)/;

async function main() {
  if (!process.env.MONGODB_MIGRATE_URI && !LOCAL_HOSTS.test(process.env.MONGODB_URI ?? '')) {
    throw new Error('Set MONGODB_MIGRATE_URI (the bv_migrate user) to build indexes on a remote database.');
  }
  await connectDb('migrate');
  const dryRun = process.argv.includes('--dry-run');
  for (const [name, model] of Object.entries(mongoose.models)) {
    if (dryRun) {
      const diff = await model.diffIndexes();
      console.log(name, JSON.stringify(diff));
    } else {
      const dropped = await model.syncIndexes();
      console.log(name, dropped.length ? `ok (dropped ${dropped.join(', ')})` : 'ok');
    }
  }
  if (!dryRun) console.log('validators', (await applyCollectionValidators()).join(', '));
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
