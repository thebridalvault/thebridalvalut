import { apiRoute } from '@/server/api-route';
import { notificationStats } from '@/server/notifications/views';
import { notificationStatsQuerySchema } from '@/validators/notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/notifications/stats?month=YYYY-MM (plan §11): a store month's messages by type, delivered and billable, for cost control; failed in the last week for the dashboard. */
export const GET = apiRoute({ permission: 'notifications:read', auth: 'session', query: notificationStatsQuerySchema }, ({ query }) => notificationStats(query.month));
