import 'server-only';
import { cleanParam } from '@/lib/notifications/templates';
import { whatsappDigits } from '@/lib/whatsapp';
import { env } from './env';
import { log, scrubText } from './log';
import { isConfigured, metaCloudProvider } from './notifications/meta-provider';

/*
 * Outgoing WhatsApp through Meta's WhatsApp Business Cloud API (D-320). A message the business
 * starts must be an approved template, so the invite is the WHATSAPP_INVITE_TEMPLATE template
 * with three body values: {{1}} the person's name, {{2}} the store name, {{3}} the link.
 * Like email, sending never throws: a failure is logged (without the number or the link) and the
 * caller carries on, because the admin still has the link and an "Open WhatsApp" button.
 */

export interface OutgoingWhatsApp {
  /** Digits only, country code first. */
  to: string;
  template: string;
  language: string;
  params: string[];
}

export type WhatsAppTransport = (msg: OutgoingWhatsApp) => Promise<{ id?: string }>;

/** sent: Meta accepted it; failed: it was tried and refused; off: not configured or no number. */
export type WhatsAppResult = 'sent' | 'failed' | 'off';

/** Meta's Cloud API through the same provider as customer messages (src/server/notifications), E.164 with the plus. */
const cloudApi: WhatsAppTransport = async (msg) => {
  const res = await metaCloudProvider().sendTemplate({ to: `+${msg.to}`, template: msg.template, language: msg.language, bodyParams: msg.params });
  if (!res.ok) throw new Error(`whatsapp_${res.code}`);
  return { id: res.id };
};

let transport: WhatsAppTransport | null = null;

/** Tests capture messages instead of sending them (and count as configured). */
export function setWhatsAppTransport(t: WhatsAppTransport | null) {
  transport = t;
}

const configured = isConfigured;

/** Template values can't hold line breaks, tabs or runs of spaces (Meta rejects them); not cut short, the link must stay whole. */
const clean = (v: string) => cleanParam(v, 2_000);

/** Sends the staff invite template to `phone`. */
export async function sendInviteWhatsApp(phone: string | null | undefined, values: { name: string; storeName: string; url: string }): Promise<WhatsAppResult> {
  if (!phone || (!transport && !configured())) return 'off';
  const e = env();
  const msg: OutgoingWhatsApp = { to: whatsappDigits(phone), template: e.WHATSAPP_INVITE_TEMPLATE, language: e.WHATSAPP_TEMPLATE_LANG, params: [values.name, values.storeName, values.url].map(clean) };
  try {
    await (transport ?? cloudApi)(msg);
    return 'sent';
  } catch (err) {
    const error = err instanceof Error ? scrubText(err.message, 60) : 'unknown';
    log('error', 'whatsapp.failed', { kind: 'staff-invite', error });
    return 'failed';
  }
}
