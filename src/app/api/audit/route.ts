import { apiRoute } from '@/server/api-route';
import { listAudit } from '@/server/audit-query';
import { auditQuerySchema } from '@/validators/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/audit (AD-10, B7, Admin): filters by actor, action, target, outcome and day; newest first with a cursor (D-338). Read-only: no other method. */
export const GET = apiRoute({ permission: 'audit:read', auth: 'session', query: auditQuerySchema }, ({ query }) => listAudit(query));
