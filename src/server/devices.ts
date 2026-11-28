import 'server-only';
import type { ClientSession } from 'mongoose';
import { PAIRING_CODE_LENGTH, PAIRING_CODE_TTL_MINUTES } from '@/lib/kiosk-constants';
import { KioskDevice } from '@/models/KioskDevice';
import type { DeviceDTO, DevicePairingCode } from '@/services/types';
import type { AuditEntry } from './audit';
import { pepperHash, randomDigits, randomToken, sha256 } from './crypto';
import { env } from './env';
import { ApiFailure, failures } from './errors';
import { DEVICE_COOKIE } from './session';

/*
 * Kiosk devices (api-contract §3 B6, D-04). An Admin creates a device and gets an 8-digit code,
 * single use and valid for 10 minutes; the tablet trades it for a 256-bit device token in an
 * httpOnly cookie. Only hashes are stored: the code as a keyed hash (8 digits are guessable
 * offline from a plain sha256), the token as sha256 (high entropy). Revoking sets `revokedAt`;
 * every device request looks the token up with `revokedAt: null`, so it stops on the next call.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

/** 400 days, the longest a browser keeps a cookie. */
export const DEVICE_COOKIE_MAX_AGE_SEC = 400 * 86_400;
/** The cookie only travels to the kiosk pages and the kiosk API (the B6 prompt's scope). */
export const DEVICE_COOKIE_PATHS = ['/kiosk', '/api/kiosk'] as const;

const codeHash = (code: string) => pepperHash(`kiosk-pairing:${code}`);

interface DeviceRow {
  _id: unknown;
  name: string;
  pairedAt?: Date | null;
  lastSeenAt?: Date | null;
  revokedAt?: Date | null;
  pairingCodeHash?: string | null;
  pairingExpiresAt?: Date | null;
  createdAt?: Date;
}

export function deviceDto(d: DeviceRow, now = new Date()): DeviceDTO {
  const pending = Boolean(d.pairingCodeHash && d.pairingExpiresAt && d.pairingExpiresAt > now && !d.revokedAt);
  return {
    id: String(d._id),
    name: d.name,
    ...(d.pairedAt ? { pairedAt: d.pairedAt.toISOString() } : {}),
    ...(d.lastSeenAt ? { lastSeenAt: d.lastSeenAt.toISOString() } : {}),
    ...(d.revokedAt ? { revokedAt: d.revokedAt.toISOString() } : {}),
    pairingPending: pending,
    ...(pending ? { pairingExpiresAt: d.pairingExpiresAt!.toISOString() } : {}),
    createdAt: (d.createdAt ?? new Date(0)).toISOString(),
  };
}

const PROJECTION = { name: 1, pairedAt: 1, lastSeenAt: 1, revokedAt: 1, pairingCodeHash: 1, pairingExpiresAt: 1, createdAt: 1 } as const;

/** GET /api/devices: working devices first (newest first), revoked ones after. */
export async function listDevices(): Promise<{ items: DeviceDTO[] }> {
  const rows = await KioskDevice.find({}, PROJECTION).sort({ revokedAt: 1, createdAt: -1 }).limit(200).lean<DeviceRow[]>();
  const now = new Date();
  return { items: rows.map((d) => deviceDto(d, now)) };
}

/** A code no other pending device holds (two live codes can't collide). */
async function freshCode(now: Date): Promise<string> {
  for (;;) {
    const code = randomDigits(PAIRING_CODE_LENGTH);
    if (!(await KioskDevice.exists({ pairingCodeHash: codeHash(code), pairingExpiresAt: { $gt: now } }))) return code;
  }
}

/** POST /api/devices (Admin, step-up). The code is in this answer only. */
export async function createDevice(name: string, actorId: string, audit: Audit): Promise<DevicePairingCode> {
  const now = new Date();
  const code = await freshCode(now);
  const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MINUTES * 60_000);
  const device = await KioskDevice.create({ name, pairingCodeHash: codeHash(code), pairingExpiresAt: expiresAt, createdBy: actorId });
  await audit({ action: 'device.create', entity: 'device', entityId: String(device._id), after: { name } }, { critical: true });
  return { device: deviceDto(device.toObject(), now), pairingCode: code, expiresAt: expiresAt.toISOString() };
}

/**
 * POST /api/devices/[id]/code (Admin, step-up): a new code for a device whose code ran out, or to
 * move a kiosk to a new tablet. Pairing with it replaces the token, so the old tablet stops.
 */
export async function newPairingCode(id: string, audit: Audit): Promise<DevicePairingCode> {
  const now = new Date();
  const code = await freshCode(now);
  const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MINUTES * 60_000);
  const device = await KioskDevice.findOneAndUpdate({ _id: id, revokedAt: null }, { $set: { pairingCodeHash: codeHash(code), pairingExpiresAt: expiresAt } }, { returnDocument: 'after', projection: PROJECTION }).lean<DeviceRow>();
  if (!device) throw failures.notFound('That kiosk');
  await audit({ action: 'device.code', entity: 'device', entityId: id }, { critical: true });
  return { device: deviceDto(device, now), pairingCode: code, expiresAt: expiresAt.toISOString() };
}

/** PATCH /api/devices/[id] */
export async function renameDevice(id: string, name: string, audit: Audit): Promise<{ device: DeviceDTO }> {
  const before = await KioskDevice.findOneAndUpdate({ _id: id }, { $set: { name } }, { projection: PROJECTION }).lean<DeviceRow>();
  if (!before) throw failures.notFound('That kiosk');
  await audit({ action: 'device.rename', entity: 'device', entityId: id, before: { name: before.name }, after: { name } });
  return { device: deviceDto({ ...before, name }) };
}

/** DELETE /api/devices/[id] (Admin, step-up): rejected from its next request on. Repeating it is harmless. */
export async function revokeDevice(id: string, audit: Audit): Promise<null> {
  const now = new Date();
  const r = await KioskDevice.updateOne({ _id: id, revokedAt: null }, { $set: { revokedAt: now }, $unset: { deviceTokenHash: 1, pairingCodeHash: 1, pairingExpiresAt: 1 } });
  if (r.matchedCount === 0) {
    if (!(await KioskDevice.exists({ _id: id }))) throw failures.notFound('That kiosk');
    return null;
  }
  await audit({ action: 'device.revoke', entity: 'device', entityId: id }, { critical: true });
  return null;
}

/**
 * POST /api/devices/pair (public, rate limited). One conditional update: the code must be live and
 * unused, and using it removes it, so two tablets racing with the same code can't both pair.
 */
export async function pairDevice(code: string, audit: Audit): Promise<{ device: { id: string; name: string }; token: string }> {
  const now = new Date();
  const token = randomToken(32);
  const device = await KioskDevice.findOneAndUpdate(
    { pairingCodeHash: codeHash(code), pairingExpiresAt: { $gt: now }, revokedAt: null },
    { $set: { deviceTokenHash: sha256(token), pairedAt: now, lastSeenAt: now }, $unset: { pairingCodeHash: 1, pairingExpiresAt: 1 } },
    { returnDocument: 'after', projection: { name: 1 } }
  ).lean<{ _id: unknown; name: string }>();
  if (!device) {
    await audit({ action: 'device.pair', entity: 'device', outcome: 'failure' });
    throw new ApiFailure('PAIRING_CODE_INVALID', 'That code isn’t right or has expired. Ask an admin for a new one.');
  }
  await audit({ action: 'device.pair', entity: 'device', entityId: String(device._id) }, { critical: true });
  return { device: { id: String(device._id), name: device.name }, token };
}

/** Set-Cookie values for the device token, one per path (a cookie has a single Path). */
export function deviceCookies(token: string): string[] {
  const { APP_URL, NODE_ENV } = env();
  const secure = NODE_ENV === 'production' || Boolean(APP_URL?.startsWith('https:'));
  return DEVICE_COOKIE_PATHS.map((path) => [`${DEVICE_COOKIE}=${token}`, `Path=${path}`, `Max-Age=${DEVICE_COOKIE_MAX_AGE_SEC}`, 'HttpOnly', 'SameSite=Strict', ...(secure ? ['Secure'] : [])].join('; '));
}
