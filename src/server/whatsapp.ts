import 'server-only';
import { whatsappDigits } from '@/lib/whatsapp';
import { env } from './env';
import { log, scrubText } from './log';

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

const cloudApi: WhatsAppTransport = async (msg) => {
  const e = env();
  const res = await fetch(`https://graph.facebook.com/${e.WHATSAPP_API_VERSION}/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${e.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: msg.to,
      type: 'template',
      template: { name: msg.template, language: { code: msg.language }, components: [{ type: 'body', parameters: msg.params.map((text) => ({ type: 'text', text })) }] },
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`whatsapp_${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[] };
  return { id: body.messages?.[0]?.id };
};

let transport: WhatsAppTransport | null = null;

/** Tests capture messages instead of sending them (and count as configured). */
export function setWhatsAppTransport(t: WhatsAppTransport | null) {
  transport = t;
}

const configured = () => Boolean(env().WHATSAPP_PHONE_NUMBER_ID && env().WHATSAPP_ACCESS_TOKEN);

/** Template values can't hold line breaks, tabs or runs of spaces (Meta rejects them). */
const clean = (v: string) => v.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();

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
