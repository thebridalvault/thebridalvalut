import 'server-only';
import { KioskDevice } from '@/models/KioskDevice';
import type { DeviceActor, UserActor } from './actor';
import { sha256 } from './crypto';
import { actorOf, getAuthContext } from './guard';

/*
 * Resolving the caller. Sessions: the Auth.js cookie, re-validated against the database on
 * every request by getAuthContext() (B1, src/server/guard.ts). Tests swap the resolver with
 * setSessionResolver(). Devices: the httpOnly `tbv_device` cookie, hashed and looked up on every
 * call (D-04, B6 issues it).
 */

export type SessionResolver = (req: Request) => Promise<UserActor | null>;

/** Sent by background polls (the POS wishlist queue): they read the session without keeping it alive (security.md §16). */
export const BACKGROUND_HEADER = 'x-tbv-background';

const fromCookie: SessionResolver = async (req) => {
  const ctx = await getAuthContext(req, { touch: req.headers.get(BACKGROUND_HEADER) !== '1' });
  return ctx ? actorOf(ctx) : null;
};

let sessionResolver: SessionResolver = fromCookie;

export function setSessionResolver(fn: SessionResolver) {
  sessionResolver = fn;
}

export const resolveSession = (req: Request) => sessionResolver(req);

export const DEVICE_COOKIE = 'tbv_device';
const LAST_SEEN_THROTTLE_MS = 5 * 60_000;

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** The paired kiosk behind this request, or null (missing, unknown or revoked → DEVICE_REVOKED). */
export async function resolveDevice(req: Request, now = new Date()): Promise<DeviceActor | null> {
  const token = readCookie(req, DEVICE_COOKIE);
  if (!token || token.length < 32 || token.length > 128) return null;
  const device = await KioskDevice.findOne({ deviceTokenHash: sha256(token), revokedAt: null }, { _id: 1, lastSeenAt: 1 }).lean();
  if (!device) return null;
  if (!device.lastSeenAt || now.getTime() - device.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    await KioskDevice.updateOne({ _id: device._id }, { $set: { lastSeenAt: now } });
  }
  return { type: 'device', id: String(device._id) };
}
