import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import '@/models'; // register every model so all indexes exist
import { connectDb, disconnectDb } from '../db';
import { applyCollectionValidators } from '../db-validators';
import { resetEnvCache } from '../env';
import { setRateLimitClock } from '../rate-limit';

/*
 * Server tests run against a throwaway single-node replica set (transactions need one).
 * `npm run test:server` runs with `--conditions=react-server`, the condition Next uses for
 * server code, so `import 'server-only'` resolves outside Next.
 */
/** Mid-window for every window length in use (60 s to a day), so no test counts across a window edge. */
const RATE_LIMIT_NOW = Date.UTC(2100, 0, 1, 12, 0, 30);

export async function startTestDb() {
  setRateLimitClock(() => RATE_LIMIT_NOW);
  const rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = rs.getUri('tbv_test');
  (process.env as Record<string, string>).NODE_ENV = 'test';
  resetEnvCache();
  await connectDb();
  // Build every index now so unique/TTL behaviour is real in the tests.
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  // And the database-side rules on bookings and payments (B5).
  await applyCollectionValidators();
  return {
    async reset() {
      const db = mongoose.connection.db!;
      for (const c of await db.collections()) await c.deleteMany({});
    },
    async stop() {
      await disconnectDb();
      await rs.stop();
    },
  };
}
