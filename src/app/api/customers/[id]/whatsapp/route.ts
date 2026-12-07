import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { getCustomerProfile } from '@/server/customers';
import { setWhatsAppConsent } from '@/server/notifications/consent';
import { getStoreSettings } from '@/server/settings';
import { ObjectId } from '@/validators/common';
import { whatsappConsentSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/customers/[id]/whatsapp (plan §7): record WhatsApp consent (with the number to use) or
 * a member of staff's opt-out. Audited as customer.whatsapp.opt_in / opt_out without the number.
 * Answers the customer profile, so the screen shows the new state.
 */
export const POST = apiRoute(
  { permission: 'customers:write', auth: 'session', params: z.object({ id: ObjectId }), body: whatsappConsentSchema, rateLimit: { key: 'user', limit: 120, windowSec: 60 * 60 } },
  async ({ params, body, actor, audit }) => {
    const settings = await getStoreSettings();
    await setWhatsAppConsent(params.id, { ...body, source: 'admin' }, { actorId: userOf(actor).id, audit, settings });
    return getCustomerProfile(params.id);
  }
);
