import { apiRoute } from '@/server/api-route';
import { logJob } from '@/server/log';
import { createDueReminders } from '@/server/reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * Pickup, return and overdue reminders into the WhatsApp outbox (docs/whatsapp/plan.md §6): hourly
 * from the external scheduler. Each reminder's dedupe key holds its day, so running it twice, or
 * alongside the daily safety net, adds nothing. CRON_SECRET bearer (apiRoute auth 'cron').
 */
const run = () => logJob('reminders', () => createDueReminders());

export const GET = apiRoute({ permission: 'cron:run', auth: 'cron' }, run);
export const POST = apiRoute({ permission: 'cron:run', auth: 'cron' }, run);
