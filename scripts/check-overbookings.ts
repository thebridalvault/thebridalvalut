/*
 * npm run db:check-overbookings [-- --from YYYY-MM-DD]
 *
 * B8 "suspected double-booking" runbook (docs/backend/runbooks.md §4): lists every product booked
 * beyond its stock on some day, by the stored windows (src/server/overbooking.ts), from today or
 * --from. Read only; bv_reports is enough. Exits 1 when anything is overbooked; `late_return`
 * (an overdue item still out runs into the next booking) and `short` (more booked than is usable
 * after a damaged return) rows are printed but don't fail.
 */
import '@/models';
import { connectDb, disconnectDb } from '@/server/db';
import { findOverbookings } from '@/server/overbooking';

async function main() {
  const i = process.argv.indexOf('--from');
  const from = i > 0 ? process.argv[i + 1] : undefined;
  if (from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error('--from takes a day, YYYY-MM-DD.');
  await connectDb();
  const found = await findOverbookings({ from });
  for (const o of found) console.log(JSON.stringify(o));
  const count = (kind: string) => found.filter((o) => o.kind === kind).length;
  const overbooked = count('overbooked');
  console.log(JSON.stringify({ overbooked, lateReturn: count('late_return'), short: count('short') }));
  if (overbooked) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
