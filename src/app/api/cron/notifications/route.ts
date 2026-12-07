import { apiRoute } from '@/server/api-route';
import { logJob } from '@/server/log';
import { drainQueue } from '@/server/notifications/worker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * The WhatsApp outbox (docs/whatsapp/plan.md §5–§6): every 5 minutes from the external scheduler
 * (deployment.md §5). Sends what is due (scheduled reminders, retries, messages held by quiet
 * hours), settles sends whose outcome is unknown, and stops within its time budget. Each message
 * is claimed atomically, so overlapping runs never send one twice. CRON_SECRET bearer, compared in
 * constant time (apiRoute auth 'cron'); logs cron.completed / cron.failed with job "notifications".
 */
const run = () => logJob('notifications', () => drainQueue(new Date(), { budgetMs: 45_000 }));

export const GET = apiRoute({ permission: 'cron:run', auth: 'cron' }, run);
export const POST = apiRoute({ permission: 'cron:run', auth: 'cron' }, run);
