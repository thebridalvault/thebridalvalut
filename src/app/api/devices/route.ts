import { apiRoute, json } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { createDevice, listDevices } from '@/server/devices';
import { deviceCreateSchema } from '@/validators/device';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/devices (B6, AD-07): every kiosk tablet with when it paired and was last seen. */
export const GET = apiRoute({ permission: 'devices:manage', auth: 'session' }, () => listDevices());

/* POST /api/devices: a new kiosk and its 8-digit pairing code (shown once, valid 10 minutes). Step-up. */
export const POST = apiRoute({ permission: 'devices:manage', auth: 'session', body: deviceCreateSchema, stepUp: true }, async ({ body, actor, audit }) =>
  json(await createDevice(body.name, userOf(actor).id, audit), 201)
);
