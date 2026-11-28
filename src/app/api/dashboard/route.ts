import { apiRoute } from '@/server/api-route';
import { holds } from '@/server/authorize';
import { getDashboard } from '@/server/dashboard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/dashboard (AD-01, B7): counts for everyone with the dashboard; money KPIs only with dashboard:read_money (OQ-18). */
export const GET = apiRoute({ permission: 'dashboard:read', auth: 'session' }, ({ actor }) => getDashboard({ money: holds(actor, 'dashboard:read_money') }));
