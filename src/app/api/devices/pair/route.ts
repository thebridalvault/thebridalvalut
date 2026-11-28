import { apiRoute } from '@/server/api-route';
import { deviceCookies, pairDevice } from '@/server/devices';
import { enforce } from '@/server/rate-limit';
import { devicePairSchema } from '@/validators/device';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Across every IP, so a spread-out guesser still meets a wall (an 8-digit code lives 10 minutes). */
const ALL_IPS = { name: 'devices.pair:all', limit: 60, windowSec: 15 * 60 };

/*
 * POST /api/devices/pair (public, K-01): trades a pairing code for the device token, set as an
 * httpOnly, SameSite=Strict cookie on /kiosk and /api/kiosk (Secure over https). 5 tries per IP and
 * 60 overall per 15 minutes.
 */
export const POST = apiRoute(
  { permission: 'public', auth: 'public', body: devicePairSchema, rateLimit: { key: 'ip', limit: 5, windowSec: 15 * 60 } },
  async ({ body, audit }) => {
    await enforce(ALL_IPS, 'all');
    const { device, token } = await pairDevice(body.code, audit);
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8' });
    for (const c of deviceCookies(token)) headers.append('set-cookie', c);
    return new Response(JSON.stringify({ device }), { status: 200, headers });
  }
);
