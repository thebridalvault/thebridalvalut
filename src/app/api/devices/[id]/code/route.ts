import { z } from 'zod';
import { apiRoute, json } from '@/server/api-route';
import { newPairingCode } from '@/server/devices';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/devices/[id]/code (B6, D-325): a fresh pairing code for this kiosk; pairing with it replaces the old tablet. Step-up. */
export const POST = apiRoute({ permission: 'devices:manage', auth: 'session', params: z.object({ id: ObjectId }), stepUp: true }, async ({ params, audit }) =>
  json(await newPairingCode(params.id, audit), 201)
);
