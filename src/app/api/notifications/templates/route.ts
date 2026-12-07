import { apiRoute } from '@/server/api-route';
import { templateStatuses } from '@/server/notifications/views';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/notifications/templates (plan §9): Meta's last status for each WhatsApp template, from the template webhook. Admin (Settings). */
export const GET = apiRoute({ permission: 'settings:read', auth: 'session' }, () => templateStatuses());
