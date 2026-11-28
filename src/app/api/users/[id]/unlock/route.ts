import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { unlockUser } from '@/server/users';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/users/[id]/unlock (B2, prompt): ends a sign-in lock after too many wrong passwords. */
export const POST = apiRoute({ permission: 'users:manage', auth: 'session', params: z.object({ id: ObjectId }) }, async ({ params, audit }) => unlockUser(params.id, audit));
