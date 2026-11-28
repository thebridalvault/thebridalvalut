import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { signOutEverywhere } from '@/server/users';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/users/[id]/sign-out (B2, prompt): every session of that person ends on its next request. */
export const POST = apiRoute({ permission: 'users:manage', auth: 'session', params: z.object({ id: ObjectId }) }, async ({ params, audit }) => signOutEverywhere(params.id, audit));
