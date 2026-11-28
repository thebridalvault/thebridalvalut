import 'server-only';
import type { ClientSession } from 'mongoose';
import { Counter } from '@/models/Counter';

/*
 * Atomic sequences (D-193): `invoice:<year>`, `booking:<year>`, `receipt:<year>`. Call inside the
 * transaction that creates the numbered record, so an aborted checkout doesn't burn a number.
 * Format the number with docNumber() from src/lib/doc-numbers.ts.
 */

/**
 * The counter behind a document series (D-336). With yearly reset the number carries the year,
 * so each year has its own sequence; without it the number has no year, so one sequence runs on
 * for ever (`invoice:all`), or January would issue TBV-000001 a second time.
 */
export const counterName = (series: string, year: string, resetsYearly: boolean) => `${series}:${resetsYearly ? year : 'all'}`;

export async function nextSeq(name: string, session?: ClientSession): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session }).lean();
  return doc!.seq;
}

/** The last number issued, without issuing one (settings: invoiceMinNextNumber). */
export async function currentSeq(name: string): Promise<number> {
  const doc = await Counter.findById(name).lean();
  return doc?.seq ?? 0;
}

/**
 * Claims a once-only slot (e.g. `cron:daily:2026-11-17`): true for the first caller, false after.
 */
export async function claimOnce(name: string): Promise<boolean> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' }).lean();
  return doc!.seq === 1;
}
