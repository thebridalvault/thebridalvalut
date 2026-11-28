import type { DeviceCreateInput, DeviceUpdateInput } from '@/validators/device';
import { http } from './http';
import type { DeviceDTO, DevicePairingCode } from './types';

/**
 * api-contract §3 B6: kiosk devices (AD-07, Admin) and pairing (K-01, public). Goes live with
 * the `kiosk` service: a paired tablet is what the live kiosk endpoints accept.
 */
export interface DevicesService {
  /** GET /api/devices */
  list(): Promise<{ items: DeviceDTO[] }>;
  /** POST /api/devices (step-up): the 8-digit code is in this answer only. */
  create(input: DeviceCreateInput): Promise<DevicePairingCode>;
  /** POST /api/devices/[id]/code (step-up): a fresh code; using it moves the kiosk to the tablet that pairs. */
  newCode(id: string): Promise<DevicePairingCode>;
  /** PATCH /api/devices/[id] */
  rename(id: string, input: DeviceUpdateInput): Promise<{ device: DeviceDTO }>;
  /** DELETE /api/devices/[id] (step-up): the tablet is refused from its next request (DEVICE_REVOKED). */
  revoke(id: string): Promise<void>;
  /** POST /api/devices/pair (public). PAIRING_CODE_INVALID, RATE_LIMITED { retryAfterSec }. Sets the httpOnly device cookie. */
  pair(code: string): Promise<{ device: { id: string; name: string } }>;
}

const liveDevices: DevicesService = {
  list: () => http.get('/api/devices'),
  create: (input) => http.post('/api/devices', input),
  newCode: (id) => http.post(`/api/devices/${id}/code`),
  rename: (id, input) => http.patch(`/api/devices/${id}`, input),
  revoke: (id) => http.delete(`/api/devices/${id}`),
  pair: (code) => http.post('/api/devices/pair', { code }),
};

export const devices: DevicesService = liveDevices;
