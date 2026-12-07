import { apiRoute } from '@/server/api-route';
import { listNotifications } from '@/server/notifications/views';
import { notificationListQuerySchema } from '@/validators/notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/notifications (docs/whatsapp/plan.md §9): customer WhatsApp messages, newest first; the log page and the POS confirmation's live status (by order). */
export const GET = apiRoute({ permission: 'notifications:read', auth: 'session', query: notificationListQuerySchema }, ({ query }) => listNotifications(query));
