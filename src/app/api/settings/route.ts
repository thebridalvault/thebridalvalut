import { apiRoute } from '@/server/api-route';
import { failures } from '@/server/errors';
import { getStoreSettings, settingsDto, updateStoreSettings } from '@/server/settings';
import { storeSettingsUpdateSchema } from '@/validators/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/settings (B2): the whole document for Admin (the exit PIN only as `exitPinSet`). */
export const GET = apiRoute({ permission: 'settings:read', auth: 'session' }, async () => settingsDto(await getStoreSettings({ fresh: true })));

/*
 * PATCH /api/settings (B2): any sections plus `version` (STALE_VERSION on mismatch). Every save
 * needs a recent step-up (the prompt; the contract asked only for some sections, D-273) and is
 * audited with before and after.
 */
export const PATCH = apiRoute({ permission: 'settings:write', auth: 'session', body: storeSettingsUpdateSchema, stepUp: true }, async ({ actor, body, audit }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  return updateStoreSettings(body, actor.id, audit);
});
