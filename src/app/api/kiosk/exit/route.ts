import { apiRoute } from '@/server/api-route';
import { verifyExitPin } from '@/server/kiosk';
import { kioskExitSchema } from '@/validators/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/kiosk/exit (B6, D-170): the staff exit PIN. INVALID_PIN { attemptsLeft }; 5 wrong → RATE_LIMITED 60 s. Audited. */
export const POST = apiRoute({ permission: 'kiosk:exit', auth: 'session_or_device', body: kioskExitSchema }, ({ body, actor, audit }) =>
  verifyExitPin(body.pin, actor.type === 'device' || actor.type === 'user' ? `${actor.type}:${actor.id}` : 'unknown', audit)
);
