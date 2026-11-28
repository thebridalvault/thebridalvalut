import { apiRoute } from '@/server/api-route';
import { directory } from '@/server/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/users/directory (B2, D-208): active people for "Closed by"; never emails. */
export const GET = apiRoute({ permission: 'users:read_directory', auth: 'session' }, async () => directory());
