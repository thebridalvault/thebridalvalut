import { apiRoute } from '@/server/api-route';
import { log, logJob } from '@/server/log';
import { findOverbookings } from '@/server/overbooking';
import { runDaily } from '@/server/reminders';
import { objectStore } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/*
 * The daily job (B7, D-339): the end of cleaning (T7a) once per store day from 09:00, and, as a
 * safety net for the external scheduler, the WhatsApp reminders and the outbox (docs/whatsapp;
 * both idempotent, so a repeat sends nothing twice). `Authorization: Bearer ${CRON_SECRET}`,
 * compared in constant time (apiRoute auth 'cron'); anything else is 401. Vercel Cron calls GET
 * once a day at 04:00 UTC (vercel.json, D-367); POST is the same job for a manual trigger. Every
 * run logs cron.completed or cron.failed (B8: the failed-run alert, docs/backend/monitoring.md),
 * and checks the whole database for double-bookings: any product booked beyond its stock logs
 * booking.overbooked, the one alert that pages at once (runbooks.md §4). It also sweeps storage
 * (D-378, Cloudinary has no lifecycle rules): raw uploads never completed after a day, emailed
 * PDF copies after their link (7 days) plus one.
 */
async function daily() {
  const result = await logJob('daily', () => runDaily());
  const overbooked = (await findOverbookings()).filter((o) => o.kind === 'overbooked');
  for (const o of overbooked) log('error', 'booking.overbooked', { productId: o.productId, sku: o.sku, day: o.day, blocked: o.blocked, stockQty: o.stockQty, bookings: o.bookingNumbers });
  const swept = await sweepStorage();
  return { ...result, overbooked: overbooked.length, swept };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A storage error is logged, never fails the job. */
async function sweepStorage(): Promise<number> {
  try {
    const store = await objectStore();
    return (await store.deleteOlderThan('private', 'tmp/', DAY_MS)) + (await store.deleteOlderThan('private', 'documents/sent/', 8 * DAY_MS));
  } catch {
    log('error', 'storage.delete_failed', { kind: 'sweep' });
    return 0;
  }
}
export const GET = apiRoute({ permission: 'cron:run', auth: 'cron' }, daily);
export const POST = apiRoute({ permission: 'cron:run', auth: 'cron' }, daily);
