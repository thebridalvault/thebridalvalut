import { z } from 'zod';
import { DEVICE_NAME_MAX, PAIRING_CODE_LENGTH, PAIRING_CODE_PATTERN } from '@/lib/kiosk-constants';

/* Kiosk devices and pairing (api-contract §3 B6, AD-07, K-01). */

export { DEVICE_NAME_MAX, PAIRING_CODE_LENGTH, PAIRING_CODE_PATTERN };

const deviceName = z.string().trim().min(1, 'Name the kiosk, e.g. “Front window tablet”.').max(DEVICE_NAME_MAX, `Use ${DEVICE_NAME_MAX} characters or fewer.`);

/** POST /api/devices */
export const deviceCreateSchema = z.object({ name: deviceName });

/** PATCH /api/devices/[id] */
export const deviceUpdateSchema = z.object({ name: deviceName });

/** POST /api/devices/pair. Spaces and dashes typed with the code are ignored. */
export const devicePairSchema = z.object({
  code: z
    .string()
    .max(32)
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(PAIRING_CODE_PATTERN, `Enter the ${PAIRING_CODE_LENGTH}-digit code.`)),
});

export type DeviceCreateInput = z.infer<typeof deviceCreateSchema>;
export type DeviceUpdateInput = z.infer<typeof deviceUpdateSchema>;
