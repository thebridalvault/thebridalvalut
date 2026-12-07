import 'server-only';
import type { Types } from 'mongoose';
import { LOCAL_CODES, UNREACHABLE_CODE } from '@/lib/notifications/meta-errors';
import { inQuietHours, nextOpen } from '@/lib/notifications/schedule';
import { NOTIFICATION_TEMPLATES, templateNameFor, templateParams } from '@/lib/notifications/templates';
import type { WhatsAppLanguage } from '@/lib/notifications/constants';
import { last4, toE164 } from '@/lib/phone';
import { Customer } from '@/models/Customer';
import { Notification } from '@/models/Notification';
import type { Actor } from '../actor';
import { writeAudit } from '../audit';
import { openField } from '../customer-pii';
import { resolveDocument } from '../documents';
import { errorText, log } from '../log';
import { getStoreSettings, type StoredSettings } from '../settings';
import { emailFallback } from './email-fallback';
import { getProvider, recipientAllowed } from './index';
import { buildMessage, type NotificationRow } from './messages';
import type { MessagingProvider, ProviderFailure } from './provider';

/*
 * The sending side of the outbox (docs/whatsapp/plan.md §5).
 *
 * Claim: one atomic findOneAndUpdate moves a due row from `queued` to `sending` with a lock, so two
 * workers (the after() send, two cron runs, two instances) can never both have it.
 *
 * Phases: `preparing` (checks, amounts, PDF, media upload) may be redone after a crash; `calling`
 * means the request to Meta may have gone out. Meta takes no idempotency key, so a send whose
 * outcome is unknown (a timeout, a crash mid-call) is never retried on its own: it waits
 * UNKNOWN_HOLD_MS for a status webhook carrying our id (biz_opaque_callback_data), and otherwise
 * fails with "check before resending". Never sending twice beats sending late.
 *
 * Before each send it re-checks what could have changed since the row was queued: WhatsApp on,
 * quiet hours, consent, the number, the allowlist, and whether the message still makes sense.
 */

export const MAX_ATTEMPTS = 5;
/** Minutes before each retry: 1, 5, 15, 60. */
export const RETRY_DELAYS_MIN = [1, 5, 15, 60];
const LOCK_MS = 2 * 60_000;
export const UNKNOWN_HOLD_MS = 15 * 60_000;
/** Meta keeps uploaded media 30 days; a retry reuses it until a day before. */
const MEDIA_REUSE_MS = 29 * 86_400_000;

const SYSTEM: Actor = { type: 'cron' };

type Row = NotificationRow & {
  _id: Types.ObjectId;
  attempts: number;
  customerId?: Types.ObjectId;
  mediaId?: string;
  mediaUploadedAt?: Date;
  filename?: string;
  createdBy?: Types.ObjectId;
  resendOf?: Types.ObjectId;
};

export type Outcome = 'sent' | 'retry' | 'failed' | 'skipped' | 'cancelled' | 'deferred' | 'unknown' | 'lost';

/** Takes one due message (or the given one) for this worker. */
async function claim(now: Date, id?: string): Promise<Row | null> {
  const due = [{ status: 'queued', nextAttemptAt: { $lte: now } }, { status: 'sending', phase: 'preparing', lockedUntil: { $lt: now } }];
  return Notification.findOneAndUpdate(
    id ? { _id: id, $or: due } : { $or: due },
    { $set: { status: 'sending', phase: 'preparing', lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
    { sort: { nextAttemptAt: 1 }, returnDocument: 'after' }
  ).lean<Row>();
}

/** Writes the end of this attempt, only while this worker still holds the row. */
async function settle(n: Row, set: Record<string, unknown>, unset: string[] = []): Promise<boolean> {
  const r = await Notification.updateOne(
    { _id: n._id, status: 'sending', attempts: n.attempts },
    { $set: set, $unset: Object.fromEntries(['lockedUntil', 'phase', ...unset].map((k) => [k, 1])) }
  );
  return r.modifiedCount === 1;
}

const ended = (status: string, now: Date, error?: { code: string; title: string }) => ({ status, ...(status === 'failed' ? { failedAt: now } : {}), ...(error ? { lastError: error } : {}) });

async function finish(n: Row, s: StoredSettings, status: 'failed' | 'skipped_no_consent' | 'skipped_no_phone' | 'skipped_not_allowed' | 'skipped_disabled' | 'cancelled', now: Date, error?: { code: string; title: string }) {
  if (await settle(n, ended(status, now, error))) {
    if (status !== 'cancelled' && status !== 'skipped_not_allowed') await emailFallback(n, s).catch((e) => log('error', 'email.failed', { kind: 'whatsapp-fallback', error: errorText(e) }));
  }
}

/** The PDF header: render the document the message is about and upload it (or reuse the upload). */
async function documentFor(n: Row, doc: { orderId: string; req: Parameters<typeof resolveDocument>[1]; filenamePrefix: string }, s: StoredSettings, provider: MessagingProvider, now: Date) {
  if (n.mediaId && n.mediaUploadedAt && now.getTime() - new Date(n.mediaUploadedAt).getTime() < MEDIA_REUSE_MS) return { ok: true as const, mediaId: n.mediaId, filename: n.filename };
  let resolved: Awaited<ReturnType<typeof resolveDocument>>;
  let pdf: Buffer;
  try {
    resolved = await resolveDocument(doc.orderId, doc.req);
    pdf = await resolved.render(s);
  } catch (e) {
    log('error', 'whatsapp.failed', { kind: n.type, step: 'document', error: errorText(e) });
    return { ok: false as const, failure: { ok: false, class: 'permanent', code: LOCAL_CODES.noDocument, title: 'The bill PDF could not be made' } satisfies ProviderFailure };
  }
  const prefix = resolved.kind === 'booking_slip' ? 'Booking' : resolved.kind === 'receipt' ? 'Receipt' : doc.filenamePrefix;
  const filename = `${prefix}-${resolved.number.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
  const up = await provider.uploadMedia(pdf, 'application/pdf', filename);
  if (!up.ok) return { ok: false as const, failure: up };
  await Notification.updateOne({ _id: n._id }, { $set: { mediaId: up.id, mediaUploadedAt: now, filename } });
  return { ok: true as const, mediaId: up.id, filename };
}

/** A provider refusal: retry later, or end it. */
async function failure(n: Row, s: StoredSettings, f: ProviderFailure, now: Date): Promise<Outcome> {
  const error = { code: f.code, title: f.title };
  if (f.class === 'retry' && n.attempts < MAX_ATTEMPTS) {
    const delay = RETRY_DELAYS_MIN[Math.min(n.attempts - 1, RETRY_DELAYS_MIN.length - 1)]!;
    await settle(n, { status: 'queued', nextAttemptAt: new Date(now.getTime() + delay * 60_000), lastError: error });
    log('warn', 'whatsapp.retry', { id: String(n._id), type: n.type, code: f.code, attempt: n.attempts, inMin: delay });
    return 'retry';
  }
  if (f.class === 'config') log('error', 'whatsapp.config_error', { id: String(n._id), type: n.type, code: f.code, title: f.title });
  else log('error', 'whatsapp.failed', { id: String(n._id), type: n.type, code: f.code });
  if (f.code === String(UNREACHABLE_CODE) && n.customerId) await markUnreachable(n.customerId, now);
  await finish(n, s, 'failed', now, error);
  return 'failed';
}

/** Meta says the number can't get WhatsApp messages: no more tries until staff confirm the number. */
export async function markUnreachable(customerId: Types.ObjectId | string, now = new Date()) {
  await Customer.updateOne({ _id: customerId, 'notifications.whatsapp.optIn': true }, { $set: { 'notifications.whatsapp.status': 'unreachable', updatedAt: now } });
}

interface CustomerRow {
  _id: Types.ObjectId;
  phoneEnc?: string;
  anonymisedAt?: Date;
  mergedInto?: unknown;
  notifications?: { whatsapp?: { optIn?: boolean; status?: string; language?: string; phoneEnc?: string } };
}

async function process1(n: Row, s: StoredSettings, provider: MessagingProvider, now: Date): Promise<Outcome> {
  const wa = s.whatsapp;
  if (!wa.enabled) return finish(n, s, 'skipped_disabled', now).then(() => 'skipped' as const);

  // Quiet hours: back in the queue until they end; this pass doesn't count as an attempt.
  if (inQuietHours(now, wa.quietHours, s.timezone)) {
    await Notification.updateOne({ _id: n._id, status: 'sending', attempts: n.attempts }, { $set: { status: 'queued', nextAttemptAt: nextOpen(now, wa.quietHours, s.timezone) }, $inc: { attempts: -1 }, $unset: { lockedUntil: 1, phase: 1 } });
    return 'deferred';
  }

  const built = await buildMessage(n, s, now);
  if (!built.ok) return finish(n, s, 'cancelled', now, { code: 'stale', title: built.stale }).then(() => 'cancelled' as const);
  const m = built.message;

  const customerId = m.customerId ?? (n.customerId ? String(n.customerId) : undefined);
  const c = customerId ? await Customer.findById(customerId, { phoneEnc: 1, anonymisedAt: 1, mergedInto: 1, notifications: 1 }).lean<CustomerRow>() : null;
  if (!c || c.anonymisedAt || c.mergedInto) return finish(n, s, 'skipped_no_phone', now).then(() => 'skipped' as const);
  const consent = c.notifications?.whatsapp;
  if (!consent?.optIn) return finish(n, s, 'skipped_no_consent', now).then(() => 'skipped' as const);
  if (consent.status === 'unreachable') return finish(n, s, 'skipped_no_phone', now, { code: String(UNREACHABLE_CODE), title: 'Number marked unreachable' }).then(() => 'skipped' as const);

  // Decrypted here, used for this one call, never stored or logged (only the last four digits).
  const id = String(c._id);
  const raw = consent.phoneEnc ? openField(id, 'whatsapp_phone', consent.phoneEnc) : openField(id, 'phone', c.phoneEnc);
  const to = toE164(raw, wa.defaultCountry);
  if (!to) return finish(n, s, 'skipped_no_phone', now).then(() => 'skipped' as const);
  if (!recipientAllowed(to, provider)) return finish(n, s, 'skipped_not_allowed', now).then(() => 'skipped' as const);

  const def = NOTIFICATION_TEMPLATES[n.type];
  const language = (consent.language && (wa.languages as string[]).includes(consent.language) ? consent.language : wa.defaultLanguage) as WhatsAppLanguage;
  const template = templateNameFor(n.type, wa.templateNames);
  const params = templateParams(def, m.values);

  let document: { mediaId: string; filename?: string } | undefined;
  if (def.header === 'DOCUMENT') {
    if (!m.document) return failure(n, s, { ok: false, class: 'permanent', code: LOCAL_CODES.noDocument, title: 'No document for this bill' }, now);
    const d = await documentFor(n, m.document, s, provider, now);
    if (!d.ok) return failure(n, s, d.failure, now);
    document = { mediaId: d.mediaId, filename: d.filename };
  }

  // From here the request may reach Meta: a crash or timeout after this line is never retried blindly.
  const calling = await Notification.updateOne(
    { _id: n._id, status: 'sending', attempts: n.attempts },
    { $set: { phase: 'calling', lockedUntil: new Date(now.getTime() + LOCK_MS), templateName: template, language, params, amounts: m.amounts, phoneLast4: last4(to), customerId: c._id } }
  );
  if (calling.modifiedCount !== 1) return 'lost';

  const res = await provider.sendTemplate({ to, template, language, bodyParams: params.map((p) => p.value), document, callbackRef: String(n._id) });
  if (res.ok) {
    // A fast status webhook may have moved it on already (adopted by our id): then only fill the gaps.
    if (!(await settle(n, { status: 'sent', providerMessageId: res.id, sentAt: now }, ['lastError', 'unknownOutcomeUntil']))) {
      await Notification.updateOne({ _id: n._id, providerMessageId: { $exists: false } }, { $set: { providerMessageId: res.id, sentAt: now } });
    }
    log('info', 'whatsapp.sent', { id: String(n._id), type: n.type, template, attempt: n.attempts });
    if (n.type === 'rental_bill' || n.type === 'sale_bill') {
      await writeAudit(SYSTEM, { action: 'notification.bill_sent', entity: n.bookingId ? 'booking' : 'order', entityId: String(n.bookingId ?? n.orderId), after: { template, phoneLast4: last4(to), amounts: m.amounts }, meta: { notificationId: String(n._id) } });
    }
    return 'sent';
  }
  if (res.unknownOutcome) {
    await Notification.updateOne(
      { _id: n._id, status: 'sending', attempts: n.attempts },
      { $set: { unknownOutcomeUntil: new Date(now.getTime() + UNKNOWN_HOLD_MS), lockedUntil: new Date(now.getTime() + UNKNOWN_HOLD_MS), lastError: { code: res.code, title: res.title } } }
    );
    log('warn', 'whatsapp.retry', { id: String(n._id), type: n.type, code: res.code, unknownOutcome: true });
    return 'unknown';
  }
  return failure(n, s, res, now);
}

/** Runs one claimed message; an unexpected error puts it back for a retry (or fails it at the limit). */
async function run(n: Row, s: StoredSettings, now: Date): Promise<Outcome> {
  const provider = getProvider();
  try {
    return await process1(n, s, provider, now);
  } catch (e) {
    log('error', 'whatsapp.failed', { id: String(n._id), type: n.type, error: errorText(e) });
    // Only a row still before the call can be retried; one that reached `calling` waits for the webhook.
    const row = await Notification.findById(n._id, { phase: 1 }).lean<{ phase?: string }>();
    if (row?.phase === 'calling') return 'unknown';
    return failure(n, s, { ok: false, class: 'retry', code: 'internal', title: 'Internal error' }, now);
  }
}

/**
 * Sends that went quiet: a crash during `calling` starts the unknown-outcome wait, and a wait that
 * ran out without a status webhook ends as failed, for staff to check and resend.
 */
export async function settleUnknown(now = new Date()): Promise<number> {
  await Notification.updateMany(
    { status: 'sending', phase: 'calling', lockedUntil: { $lt: now }, unknownOutcomeUntil: { $exists: false } },
    { $set: { unknownOutcomeUntil: new Date(now.getTime() + UNKNOWN_HOLD_MS), lockedUntil: new Date(now.getTime() + UNKNOWN_HOLD_MS) } }
  );
  const r = await Notification.updateMany(
    { status: 'sending', unknownOutcomeUntil: { $lt: now } },
    { $set: { status: 'failed', failedAt: now, lastError: { code: LOCAL_CODES.unknownOutcome, title: 'No confirmation from WhatsApp' } }, $unset: { lockedUntil: 1, phase: 1, unknownOutcomeUntil: 1 } }
  );
  return r.modifiedCount;
}

/** Right after an event (afterResponse): these messages, now, if they are due. Never throws. */
export async function sendNow(ids: string[], now = new Date()): Promise<void> {
  if (!ids.length) return;
  try {
    const s = await getStoreSettings();
    for (const id of ids) {
      const n = await claim(now, id);
      if (n) await run(n, s, now);
    }
  } catch (e) {
    log('error', 'whatsapp.failed', { step: 'send_now', error: errorText(e) });
  }
}

/**
 * After an event's response (afterResponse): the messages it queued for this order or booking that
 * are due now. A reminder queued for later isn't due and waits for the cron.
 */
export async function sendDueFor(where: { orderIds?: (string | undefined)[]; bookingIds?: (string | undefined)[] }, now = new Date()): Promise<void> {
  const or: Record<string, unknown>[] = [];
  const orderIds = (where.orderIds ?? []).filter(Boolean);
  const bookingIds = (where.bookingIds ?? []).filter(Boolean);
  if (orderIds.length) or.push({ orderId: { $in: orderIds } });
  if (bookingIds.length) or.push({ bookingId: { $in: bookingIds } });
  if (!or.length) return;
  try {
    const rows = await Notification.find({ status: 'queued', nextAttemptAt: { $lte: now }, $or: or }, { _id: 1 }).limit(10).lean<{ _id: Types.ObjectId }[]>();
    await sendNow(rows.map((r) => String(r._id)), now);
  } catch (e) {
    log('error', 'whatsapp.failed', { step: 'send_due', error: errorText(e) });
  }
}

export interface DrainResult {
  processed: number;
  outcomes: Partial<Record<Outcome, number>>;
  expired: number;
}

/** POST /api/cron/notifications: due messages until none are left or the time budget runs out. */
export async function drainQueue(now = new Date(), opts: { budgetMs?: number; max?: number } = {}): Promise<DrainResult> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 50_000;
  const max = opts.max ?? 50;
  const result: DrainResult = { processed: 0, outcomes: {}, expired: await settleUnknown(now) };
  const s = await getStoreSettings({ fresh: true });
  while (result.processed < max && Date.now() - started < budget) {
    const n = await claim(now);
    if (!n) break;
    const outcome = await run(n, s, now);
    result.processed += 1;
    result.outcomes[outcome] = (result.outcomes[outcome] ?? 0) + 1;
  }
  return result;
}
