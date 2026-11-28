import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { openDocumentLink, orderIdOfKey, signedDocumentUrl } from '@/server/documents';
import { ApiFailure } from '@/server/errors';
import { objectStore } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * GET /api/documents/[token] (B7, D-335): the link in an emailed invoice or receipt. The token is
 * signed and expires after 7 days; it names one stored PDF and nothing else. Each open redirects
 * to a fresh 5-minute signed URL. A forged, altered or expired link is a plain 404. Rate limited
 * per IP; opens are audited without the token.
 */
export const GET = apiRoute(
  { permission: 'public', auth: 'public', params: z.object({ token: z.string().min(20).max(600) }), rateLimit: { key: 'ip', limit: 60, windowSec: 900 } },
  async ({ params, audit }) => {
    const link = openDocumentLink(params.token);
    if (!link || !(await (await objectStore()).head('private', link.key))) throw new ApiFailure('NOT_FOUND', 'This link has expired or doesn’t work. Ask the store to send it again.');
    const { url } = await signedDocumentUrl(link.key, link.filename);
    await audit({ action: 'document.open', entity: 'order', entityId: orderIdOfKey(link.key), meta: { filename: link.filename } });
    return new Response(null, { status: 303, headers: { location: url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }
);
