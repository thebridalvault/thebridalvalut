import 'server-only';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';
import { UNREACHABLE_CODE } from '@/lib/notifications/meta-errors';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Notification } from '@/models/Notification';
import { WhatsAppInbound } from '@/models/WhatsAppInbound';
import { WhatsAppTemplate } from '@/models/WhatsAppTemplate';
import type { Actor } from '../actor';
import { writeAudit } from '../audit';
import { phoneIndexesOf, sealReply } from '../customer-pii';
import { env } from '../env';
import { errorText, log, scrubText } from '../log';
import { getStoreSettings, type StoredSettings } from '../settings';
import { optOut } from './consent';
import { emailFallback, type FallbackRow } from './email-fallback';
import { markUnreachable } from './worker';

/*
 * Meta's WhatsApp webhook, after apiRoute checked its signature (docs/whatsapp/plan.md §8; payloads
 * checked against Meta's webhook reference on 2026-12-04). Meta retries for up to 7 days and may
 * deliver an update twice or out of order, so every step is idempotent and order-proof:
 *   statuses   sent → delivered → read only ever move forward (a late "delivered" after "read" is
 *              ignored); "failed" only replaces sending/sent. Matched by Meta's message id, or by
 *              our id in biz_opaque_callback_data for a send whose answer we never got.
 *   messages   an opt-out word opts the customer out and cancels their queued messages; any other
 *              reply is kept (encrypted) for staff as "customer replied". Unique by message id.
 *   message_template_status_update  the template table in Settings › WhatsApp.
 * Anything malformed is skipped, never thrown: one odd entry must not make Meta resend the batch.
 */

const WEBHOOK: Actor = { type: 'webhook' };

const statusSchema = z.object({
  id: z.string(),
  status: z.enum(['sent', 'delivered', 'read', 'failed', 'played']),
  timestamp: z.string().optional(),
  biz_opaque_callback_data: z.string().optional(),
  errors: z.array(z.object({ code: z.number().optional(), title: z.string().optional(), message: z.string().optional() })).optional(),
  pricing: z.object({ billable: z.boolean().optional(), pricing_model: z.string().optional(), category: z.string().optional(), type: z.string().optional() }).optional(),
});

const messageSchema = z.object({
  id: z.string(),
  from: z.string().optional(),
  timestamp: z.string().optional(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string().optional(), payload: z.string().optional() }).optional(),
  interactive: z.object({ button_reply: z.object({ title: z.string() }).optional(), list_reply: z.object({ title: z.string() }).optional() }).optional(),
  context: z.object({ id: z.string().optional() }).optional(),
});

const templateStatusSchema = z.object({
  event: z.string(),
  message_template_id: z.union([z.number(), z.string()]).optional(),
  message_template_name: z.string(),
  message_template_language: z.string(),
  message_template_category: z.string().optional(),
  reason: z.string().nullable().optional(),
});

export const webhookSchema = z.object({
  object: z.string().optional(),
  entry: z
    .array(z.object({ id: z.string().optional(), changes: z.array(z.object({ field: z.string(), value: z.record(z.string(), z.unknown()) })).default([]) }))
    .default([]),
});
export type WebhookBody = z.infer<typeof webhookSchema>;

export interface WebhookResult {
  statuses: number;
  messages: number;
  optOuts: number;
  templates: number;
  ignored: number;
}

/** Forward-only ranks; `failed` is handled apart. */
const RANK: Record<string, number> = { queued: 0, sending: 0, sent: 1, delivered: 2, read: 3 };
const lower = (than: number) => Object.entries(RANK).filter(([, r]) => r < than).map(([s]) => s);

const isObjectId = (v: string | undefined): v is string => Boolean(v && mongoose.isValidObjectId(v) && /^[0-9a-f]{24}$/i.test(v));
const when = (ts: string | undefined) => (ts && /^\d+$/.test(ts) ? new Date(Number(ts) * 1000) : new Date());

async function onStatus(st: z.infer<typeof statusSchema>, s: StoredSettings): Promise<boolean> {
  const fields = { _id: 1, type: 1, dedupeKey: 1, bookingId: 1, orderId: 1, paymentId: 1, customerId: 1 };
  let n = await Notification.findOne({ providerMessageId: st.id }, fields).lean<FallbackRow & { customerId?: Types.ObjectId }>();
  if (!n && isObjectId(st.biz_opaque_callback_data)) {
    // A send whose answer we never got (timeout): Meta has it after all, so adopt its id; never resend.
    n = await Notification.findOneAndUpdate(
      { _id: st.biz_opaque_callback_data, providerMessageId: { $exists: false } },
      { $set: { providerMessageId: st.id } },
      { returnDocument: 'after', projection: fields }
    ).lean<FallbackRow & { customerId?: Types.ObjectId }>();
  }
  if (!n) return false;
  const at = when(st.timestamp);
  const pricing = st.pricing ? { pricing: { category: st.pricing.category, type: st.pricing.type, model: st.pricing.pricing_model, billable: st.pricing.billable } } : {};

  if (st.status === 'failed') {
    const err = st.errors?.[0];
    const code = err?.code !== undefined ? String(err.code) : 'failed';
    const r = await Notification.updateOne(
      { _id: n._id, status: { $in: ['sending', 'sent'] } },
      { $set: { status: 'failed', failedAt: at, lastError: { code, title: scrubText(err?.title ?? err?.message ?? 'Failed', 200) }, ...pricing }, $unset: { lockedUntil: 1, phase: 1, unknownOutcomeUntil: 1 } }
    );
    if (r.modifiedCount === 1) {
      log('error', 'whatsapp.failed', { id: String(n._id), code, via: 'webhook' });
      if (code === String(UNREACHABLE_CODE) && n.customerId) await markUnreachable(n.customerId, at);
      await emailFallback(n, s).catch((e) => log('error', 'email.failed', { kind: 'whatsapp-fallback', error: errorText(e) }));
    }
    return true;
  }

  const status = st.status === 'played' ? 'read' : st.status;
  const field = status === 'sent' ? 'sentAt' : status === 'delivered' ? 'deliveredAt' : 'readAt';
  await Notification.updateOne(
    // Forward only; a send that timed out and was given up on is revived, since it did reach WhatsApp.
    { _id: n._id, $or: [{ status: { $in: lower(RANK[status]!) } }, { status: 'failed', 'lastError.code': 'unknown_outcome' }] },
    { $set: { status, [field]: at, ...pricing }, $unset: { lockedUntil: 1, phase: 1, unknownOutcomeUntil: 1, lastError: 1, failedAt: 1 } }
  );
  // Keep each moment for the timeline even when it arrives late (read before delivered).
  await Notification.updateOne({ _id: n._id, [field]: { $exists: false } }, { $set: { [field]: at, ...pricing } });
  if (status !== 'sent') await Notification.updateOne({ _id: n._id, sentAt: { $exists: false } }, { $set: { sentAt: at } });
  return true;
}

interface CustomerHit {
  _id: Types.ObjectId;
}

async function onMessage(m: z.infer<typeof messageSchema>, s: StoredSettings): Promise<'stored' | 'opt_out' | 'duplicate'> {
  if (await WhatsAppInbound.exists({ waMessageId: m.id })) return 'duplicate';
  const text = (m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '').slice(0, 1000);

  // Who wrote: the message they replied to, else their number (a username-only user has none).
  const replied = m.context?.id ? await Notification.findOne({ providerMessageId: m.context.id }, { _id: 1, customerId: 1, bookingId: 1 }).lean<{ _id: Types.ObjectId; customerId?: Types.ObjectId; bookingId?: Types.ObjectId }>() : null;
  let customerId = replied?.customerId;
  if (!customerId && m.from) {
    const idx = phoneIndexesOf(m.from);
    const c = await Customer.findOne({ anonymisedAt: { $exists: false }, mergedInto: { $exists: false }, $or: [{ 'notifications.whatsapp.phoneIndex': { $in: idx } }, { phoneIndex: { $in: idx } }] }, { _id: 1 }).lean<CustomerHit>();
    customerId = c?._id;
  }
  let bookingId = replied?.bookingId;
  if (!bookingId && customerId) {
    const b = await Booking.findOne({ customerId, status: { $in: ['reserved', 'picked_up'] } }, { _id: 1 }).sort({ createdAt: -1 }).lean<{ _id: Types.ObjectId }>();
    bookingId = b?._id ?? (await Booking.findOne({ customerId }, { _id: 1 }).sort({ createdAt: -1 }).lean<{ _id: Types.ObjectId }>())?._id;
  }

  const word = text.trim().toLowerCase();
  const isOptOut = Boolean(word) && s.whatsapp.optOutWords.some((w) => w.trim().toLowerCase() === word);
  try {
    await WhatsAppInbound.create({
      waMessageId: m.id,
      customerId,
      bookingId,
      notificationId: replied?._id,
      type: m.type.slice(0, 30),
      // Kept only for a known customer, encrypted like their other details.
      ...(customerId && text ? { textEnc: sealReply(String(customerId), m.id, text) } : {}),
      optOut: isOptOut,
      receivedAt: when(m.timestamp),
    });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return 'duplicate';
    throw e;
  }
  if (isOptOut && customerId) {
    await optOut(String(customerId), 'customer_stop', { audit: (entry, o) => writeAudit(WEBHOOK, entry, o) });
    return 'opt_out';
  }
  return 'stored';
}

async function onTemplateStatus(v: z.infer<typeof templateStatusSchema>) {
  await WhatsAppTemplate.updateOne(
    { name: v.message_template_name, language: v.message_template_language },
    { $set: { status: v.event, ...(v.message_template_category ? { category: v.message_template_category } : {}), reason: v.reason ? scrubText(v.reason, 300) : undefined, ...(v.message_template_id ? { metaTemplateId: String(v.message_template_id) } : {}) } },
    { upsert: true }
  );
  if (v.event !== 'APPROVED') log('error', 'whatsapp.config_error', { template: v.message_template_name, language: v.message_template_language, event: v.event, reason: v.reason ?? undefined });
}

export async function handleWebhook(body: WebhookBody): Promise<WebhookResult> {
  const result: WebhookResult = { statuses: 0, messages: 0, optOuts: 0, templates: 0, ignored: 0 };
  const s = await getStoreSettings();
  const ourNumber = env().WHATSAPP_PHONE_NUMBER_ID;
  for (const entry of body.entry) {
    for (const change of entry.changes) {
      const v = change.value;
      if (change.field === 'message_template_status_update') {
        const t = templateStatusSchema.safeParse(v);
        if (t.success) {
          await onTemplateStatus(t.data);
          result.templates += 1;
        } else result.ignored += 1;
        continue;
      }
      if (change.field !== 'messages') {
        result.ignored += 1;
        continue;
      }
      // Another number on the same business account isn't ours to act on.
      const metadata = v.metadata as { phone_number_id?: string } | undefined;
      if (ourNumber && metadata?.phone_number_id && metadata.phone_number_id !== ourNumber) {
        result.ignored += 1;
        continue;
      }
      for (const raw of Array.isArray(v.statuses) ? v.statuses : []) {
        const st = statusSchema.safeParse(raw);
        if (st.success && (await onStatus(st.data, s))) result.statuses += 1;
        else result.ignored += 1;
      }
      for (const raw of Array.isArray(v.messages) ? v.messages : []) {
        const m = messageSchema.safeParse(raw);
        if (!m.success) {
          result.ignored += 1;
          continue;
        }
        const outcome = await onMessage(m.data, s);
        if (outcome === 'opt_out') result.optOuts += 1;
        if (outcome !== 'duplicate') result.messages += 1;
      }
    }
  }
  if (result.ignored) log('info', 'webhook.ignored', { count: result.ignored });
  return result;
}
