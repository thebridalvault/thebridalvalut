import 'server-only';
import { randomUUID } from 'node:crypto';
import mongoose, { type ClientSession, type QueryFilter, type Types } from 'mongoose';
import { addMonths, storeDayStart, toStoreDay, addDays } from '@/lib/dates';
import { NOTIFICATION_TYPES, type NotificationStatus, type NotificationType } from '@/lib/notifications/constants';
import { failureText } from '@/lib/notifications/meta-errors';
import { NOTIFICATION_TEMPLATES, SAMPLE_VALUES, templateNameFor, templateParams } from '@/lib/notifications/templates';
import { last4, toE164 } from '@/lib/phone';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Notification } from '@/models/Notification';
import { User } from '@/models/User';
import { WhatsAppInbound } from '@/models/WhatsAppInbound';
import { WhatsAppTemplate } from '@/models/WhatsAppTemplate';
import type { BookingMessages, CustomerReplyDTO, NotificationDTO, NotificationStats, Paged, TestMessageResult, WhatsAppTemplateStatusDTO } from '@/services/types';
import type { NotificationListQuery } from '@/validators/notifications';
import type { AuditEntry } from '../audit';
import { openReply } from '../customer-pii';
import { ApiFailure, failures } from '../errors';
import { log } from '../log';
import { getStoreSettings } from '../settings';
import { getProvider, recipientAllowed } from './index';
import { dedupeKeys, enqueue } from './outbox';

/*
 * What staff see of customer messages (docs/whatsapp/plan.md §9): the booking timeline, the POS
 * confirmation's live status, the log page and its monthly counts, plus the two staff actions,
 * a resend and the admin's test message. Never a full number: the last four digits only.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

interface Row {
  _id: Types.ObjectId;
  type: NotificationType;
  status: NotificationStatus;
  bookingId?: Types.ObjectId;
  orderId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  templateName?: string;
  language?: string;
  phoneLast4?: string;
  params?: { key: string; value: string }[];
  amounts?: Record<string, number>;
  filename?: string;
  attempts: number;
  scheduledFor: Date;
  nextAttemptAt?: Date;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  lastError?: { code?: string; title?: string };
  pricing?: { billable?: boolean; type?: string };
  resendOf?: Types.ObjectId;
  emailFallback?: { status: 'sent' | 'failed' | 'no_email'; at: Date };
  createdBy?: Types.ObjectId;
  createdAt: Date;
}

const SKIPPED: NotificationStatus[] = ['skipped_no_consent', 'skipped_no_phone', 'skipped_not_allowed', 'skipped_disabled'];
const iso = (d?: Date) => (d ? new Date(d).toISOString() : undefined);

/** Shown as an error only where staff can act on it (a queued retry keeps its last error too). */
function errorOf(r: Row): NotificationDTO['error'] {
  if (!r.lastError?.code) return undefined;
  if (r.status === 'failed' || r.status === 'queued' || r.status === 'sending' || r.status.startsWith('skipped') || r.status === 'cancelled') {
    const text = r.status === 'cancelled' ? (r.lastError.title ?? 'Cancelled') : failureText(r.lastError.code);
    return { code: r.lastError.code, title: r.lastError.title, text };
  }
  return undefined;
}

async function dtos(rows: Row[]): Promise<NotificationDTO[]> {
  const bookingIds = [...new Set(rows.map((r) => r.bookingId).filter(Boolean).map(String))];
  const customerIds = [...new Set(rows.map((r) => r.customerId).filter(Boolean).map(String))];
  const userIds = [...new Set(rows.map((r) => r.createdBy).filter(Boolean).map(String))];
  const [bookings, customers, users] = await Promise.all([
    bookingIds.length ? Booking.find({ _id: { $in: bookingIds } }, { bookingNumber: 1 }).lean<{ _id: Types.ObjectId; bookingNumber: string }[]>() : [],
    customerIds.length ? Customer.find({ _id: { $in: customerIds } }, { name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>() : [],
    userIds.length ? User.find({ _id: { $in: userIds } }, { name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>() : [],
  ]);
  const number = new Map(bookings.map((b) => [String(b._id), b.bookingNumber]));
  const name = new Map(customers.map((c) => [String(c._id), c.name]));
  const user = new Map(users.map((u) => [String(u._id), u.name]));
  return rows.map((r) => {
    const error = errorOf(r);
    return {
      id: String(r._id),
      type: r.type,
      status: r.status,
      ...(r.bookingId ? { bookingId: String(r.bookingId), bookingNumber: number.get(String(r.bookingId)) } : {}),
      ...(r.orderId ? { orderId: String(r.orderId) } : {}),
      ...(r.customerId ? { customerId: String(r.customerId), customerName: name.get(String(r.customerId)) } : {}),
      ...(r.templateName ? { templateName: r.templateName, language: r.language } : {}),
      ...(r.phoneLast4 ? { phoneLast4: r.phoneLast4 } : {}),
      ...(r.params ? { params: r.params } : {}),
      ...(r.amounts ? { amounts: r.amounts } : {}),
      ...(r.filename ? { filename: r.filename } : {}),
      attempts: r.attempts,
      scheduledFor: iso(r.scheduledFor)!,
      ...(r.status === 'queued' ? { nextAttemptAt: iso(r.nextAttemptAt) } : {}),
      ...(r.sentAt ? { sentAt: iso(r.sentAt) } : {}),
      ...(r.deliveredAt ? { deliveredAt: iso(r.deliveredAt) } : {}),
      ...(r.readAt ? { readAt: iso(r.readAt) } : {}),
      ...(r.failedAt ? { failedAt: iso(r.failedAt) } : {}),
      ...(error ? { error } : {}),
      ...(r.pricing?.billable !== undefined ? { billable: r.pricing.billable } : r.pricing?.type ? { billable: r.pricing.type === 'regular' } : {}),
      ...(r.resendOf ? { resendOf: String(r.resendOf) } : {}),
      ...(r.emailFallback ? { emailFallback: { status: r.emailFallback.status, at: iso(r.emailFallback.at)! } } : {}),
      ...(r.createdBy ? { createdBy: { id: String(r.createdBy), name: user.get(String(r.createdBy)) ?? 'Former staff' } } : {}),
      createdAt: iso(r.createdAt)!,
    };
  });
}

const oid = (id: string) => new mongoose.Types.ObjectId(id);

/** GET /api/notifications: newest first, with filters. */
export async function listNotifications(q: NotificationListQuery): Promise<Paged<NotificationDTO>> {
  const s = await getStoreSettings();
  const filter: QueryFilter<Row> = {};
  if (q.status === 'skipped') filter.status = { $in: SKIPPED };
  else if (q.status === 'problem') filter.status = { $in: ['failed', ...SKIPPED] };
  else if (q.status) filter.status = q.status;
  if (q.type) filter.type = q.type;
  if (q.bookingId) filter.bookingId = oid(q.bookingId);
  if (q.orderId) filter.orderId = oid(q.orderId);
  if (q.customerId) filter.customerId = oid(q.customerId);
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: storeDayStart(q.from, s.timezone) } : {}), ...(q.to ? { $lt: storeDayStart(addDays(q.to, 1), s.timezone) } : {}) };
  const [rows, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean<Row[]>(),
    Notification.countDocuments(filter),
  ]);
  return { items: await dtos(rows), total, page: q.page, pageSize: q.pageSize };
}

/** GET /api/bookings/[id]/messages: the booking's messages (oldest first) and the customer's replies. */
export async function bookingMessages(bookingId: string): Promise<BookingMessages> {
  if (!(await Booking.exists({ _id: bookingId }))) throw failures.notFound('That booking');
  const [rows, replies] = await Promise.all([
    Notification.find({ bookingId }).sort({ createdAt: 1, _id: 1 }).limit(200).lean<Row[]>(),
    WhatsAppInbound.find({ bookingId }).sort({ receivedAt: 1 }).limit(100).lean<{ _id: Types.ObjectId; waMessageId: string; customerId?: Types.ObjectId; type: string; textEnc?: string; optOut: boolean; receivedAt: Date; seenAt?: Date }[]>(),
  ]);
  const replyDtos: CustomerReplyDTO[] = replies.map((r) => {
    let text: string | undefined;
    if (r.textEnc && r.customerId) {
      try {
        text = openReply(String(r.customerId), r.waMessageId, r.textEnc);
      } catch {
        log('error', 'pii.decrypt_failed', { entity: 'whatsapp_reply', id: String(r._id) });
      }
    }
    return { id: String(r._id), at: r.receivedAt.toISOString(), type: r.type, ...(text ? { text } : {}), optOut: r.optOut, seen: Boolean(r.seenAt) };
  });
  return { notifications: await dtos(rows), replies: replyDtos };
}

/** Marks a booking's replies as seen (opening the booking's messages). */
export async function markRepliesSeen(bookingId: string, userId: string): Promise<void> {
  await WhatsAppInbound.updateMany({ bookingId, seenAt: { $exists: false } }, { $set: { seenAt: new Date(), seenBy: userId } });
}

/** GET /api/notifications/stats: a store month's messages by type, for the cost view. */
export async function notificationStats(month?: string, now = new Date()): Promise<NotificationStats> {
  const s = await getStoreSettings();
  const m = month ?? toStoreDay(now, s.timezone).slice(0, 7);
  const from = storeDayStart(`${m}-01`, s.timezone);
  const until = storeDayStart(addMonths(`${m}-01`, 1), s.timezone);
  const agg = await Notification.aggregate<{ _id: { type: NotificationType; status: NotificationStatus }; n: number; billable: number }>([
    { $match: { createdAt: { $gte: from, $lt: until } } },
    { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 }, billable: { $sum: { $cond: [{ $or: [{ $eq: ['$pricing.billable', true] }, { $eq: ['$pricing.type', 'regular'] }] }, 1, 0] } } } },
  ]);
  const empty = () => ({ total: 0, delivered: 0, read: 0, failed: 0, skipped: 0, billable: 0 });
  const by = new Map(NOTIFICATION_TYPES.map((t) => [t, empty()]));
  const totals = empty();
  for (const a of agg) {
    const row = by.get(a._id.type);
    if (!row) continue;
    for (const r of [row, totals]) {
      r.total += a.n;
      r.billable += a.billable;
      // Read implies delivered (a read can arrive without a delivered webhook).
      if (a._id.status === 'delivered' || a._id.status === 'read') r.delivered += a.n;
      if (a._id.status === 'read') r.read += a.n;
      if (a._id.status === 'failed') r.failed += a.n;
      if (a._id.status.startsWith('skipped')) r.skipped += a.n;
    }
  }
  const recentFailed = await Notification.countDocuments({ status: 'failed', failedAt: { $gte: new Date(now.getTime() - 7 * 86_400_000) } });
  return { month: m, rows: NOTIFICATION_TYPES.map((type) => ({ type, ...by.get(type)! })), totals, recentFailed };
}

/**
 * POST /api/notifications/[id]/resend: a new message with the same subject and an explicit key
 * (`resend:<id>:<Idempotency-Key>`), so a double click (same key) is one message and an earlier
 * resend still waiting is refused. The worker re-checks consent and the amounts as of now.
 */
export async function resendNotification(id: string, ctx: { actorId: string; idempotencyKey: string; audit: Audit }): Promise<NotificationDTO> {
  const n = await Notification.findById(id).lean<Row & { paymentId?: Types.ObjectId; receiptId?: Types.ObjectId; document?: 'default' | 'invoice' }>();
  if (!n) throw failures.notFound('That message');
  const key = dedupeKeys.resend(n._id, ctx.idempotencyKey);
  const same = await Notification.findOne({ dedupeKey: key }).lean<Row>();
  if (same) return (await dtos([same]))[0]!;
  const waiting = await Notification.exists({ $or: [{ resendOf: n._id }, { _id: n._id }], status: { $in: ['queued', 'sending'] } });
  if (waiting) throw new ApiFailure('CONFLICT', 'This message is already waiting to go out. Give it a minute.', { reason: 'already_queued' });
  const made = await enqueue([
    { type: n.type, dedupeKey: key, bookingId: n.bookingId, orderId: n.orderId, paymentId: n.paymentId, receiptId: n.receiptId, customerId: n.customerId, document: n.document, createdBy: ctx.actorId, resendOf: n._id },
  ]);
  await ctx.audit({ action: 'notification.resend', entity: n.bookingId ? 'booking' : 'order', entityId: String(n.bookingId ?? n.orderId), after: { type: n.type }, meta: { notificationId: String(n._id), resendId: made[0]?.id, previousStatus: n.status } }, { critical: true });
  const row = await Notification.findOne({ dedupeKey: key }).lean<Row>();
  return (await dtos([row!]))[0]!;
}

/**
 * POST /api/notifications/test (Settings › WhatsApp): the payment-received template with sample
 * values to the signed-in admin's own phone. Not a customer message, so no outbox row; the
 * allowlist still applies outside production.
 */
export async function sendTestMessage(userId: string, audit: Audit): Promise<TestMessageResult> {
  const s = await getStoreSettings({ fresh: true });
  const u = await User.findById(userId, { phone: 1 }).lean<{ phone?: string }>();
  const to = toE164(u?.phone, s.whatsapp.defaultCountry);
  let result: TestMessageResult;
  if (!to) result = { status: 'no_phone' };
  else {
    const provider = getProvider();
    if (!recipientAllowed(to, provider)) result = { status: 'skipped_not_allowed', phoneLast4: last4(to) };
    else {
      const def = NOTIFICATION_TEMPLATES.payment_received;
      const res = await provider.sendTemplate({
        to,
        template: templateNameFor('payment_received', s.whatsapp.templateNames),
        language: s.whatsapp.defaultLanguage,
        bodyParams: templateParams(def, SAMPLE_VALUES).map((p) => p.value),
        callbackRef: `test-${randomUUID()}`,
      });
      result = res.ok ? { status: 'sent', phoneLast4: last4(to) } : { status: 'failed', phoneLast4: last4(to), error: { code: res.code, text: failureText(res.code) } };
    }
  }
  await audit({ action: 'notification.test', entity: 'settings', entityId: 'whatsapp', outcome: result.status === 'sent' ? 'success' : 'failure', meta: { status: result.status, phoneLast4: result.phoneLast4, code: result.error?.code } });
  return result;
}

/** Settings › WhatsApp: what Meta last said about each template. */
export async function templateStatuses(): Promise<WhatsAppTemplateStatusDTO[]> {
  const rows = await WhatsAppTemplate.find({}).sort({ name: 1, language: 1 }).limit(200).lean<{ name: string; language: string; status: string; category?: string; reason?: string; updatedAt: Date }[]>();
  return rows.map((r) => ({ name: r.name, language: r.language, status: r.status, ...(r.category ? { category: r.category } : {}), ...(r.reason ? { reason: r.reason } : {}), updatedAt: r.updatedAt.toISOString() }));
}
