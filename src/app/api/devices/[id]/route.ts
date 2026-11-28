import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { renameDevice, revokeDevice } from '@/server/devices';
import { deviceUpdateSchema } from '@/validators/device';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/* PATCH /api/devices/[id]: rename a kiosk. */
export const PATCH = apiRoute({ permission: 'devices:manage', auth: 'session', params, body: deviceUpdateSchema }, ({ params, body, audit }) => renameDevice(params.id, body.name, audit));

/* DELETE /api/devices/[id]: revoke; the tablet is refused from its next request on (DEVICE_REVOKED). Step-up. */
export const DELETE = apiRoute({ permission: 'devices:manage', auth: 'session', params, stepUp: true }, ({ params, audit }) => revokeDevice(params.id, audit));
