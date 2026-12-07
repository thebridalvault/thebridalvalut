import 'server-only';
import type { ClientSession, Types } from 'mongoose';
import type { NotificationType } from '@/lib/notifications/constants';
import { Notification } from '@/models/Notification';

/*
 * Putting a customer message in the outbox (docs/whatsapp/plan.md §5). Called inside the same
 * transaction as the change it announces, so the message exists exactly when the change does.
 * The dedupe key makes it once only: a second insert with the same key changes nothing (an
 * upsert with $setOnInsert), so a retried checkout, a crash re-run or a second cron run is a no-op.
 *
 *   bill:<orderId>                       the bill after checkout (sale or rental order)
 *   pickup:<bookingId>:<pickupDay>       pickup reminder (a new pickup day is a new reminder)
 *   return:<bookingId>:<dueDay>          return reminder (an extension is a new reminder)
 *   overdue:<bookingId>:<storeDay>       one overdue reminder per store day at most
 *   payment:<paymentId>                  payment received
 *   returned:<bookingId>                 return completed with the final bill
 *   cancelled:<bookingId>                booking cancelled
 *   resend:<notificationId>:<key>        a member of staff's resend (one per Idempotency-Key)
 *   test:<uuid>                          Settings › WhatsApp test message
 */

type Id = Types.ObjectId | string;

export interface EnqueueInput {
  type: NotificationType;
  dedupeKey: string;
  bookingId?: Id;
  orderId?: Id;
  paymentId?: Id;
  receiptId?: Id;
  customerId?: Id | null;
  document?: 'default' | 'invoice';
  /** When it may go out; default now. */
  at?: Date;
  createdBy?: Id;
  resendOf?: Id;
}

export const dedupeKeys = {
  bill: (orderId: Id) => `bill:${String(orderId)}`,
  pickup: (bookingId: Id, day: string) => `pickup:${String(bookingId)}:${day}`,
  return: (bookingId: Id, day: string) => `return:${String(bookingId)}:${day}`,
  overdue: (bookingId: Id, day: string) => `overdue:${String(bookingId)}:${day}`,
  payment: (paymentId: Id) => `payment:${String(paymentId)}`,
  returned: (bookingId: Id) => `returned:${String(bookingId)}`,
  cancelled: (bookingId: Id) => `cancelled:${String(bookingId)}`,
  resend: (notificationId: Id, key: string) => `resend:${String(notificationId)}:${key}`,
};

/** The day part of a reminder key (pickup/return/overdue), to tell a stale reminder from a current one. */
export const dayOfKey = (dedupeKey: string) => dedupeKey.split(':')[2];

/** A row this call created (an existing key creates none). */
export interface Enqueued {
  id: string;
  dedupeKey: string;
}

/**
 * Inserts each message unless its key exists; returns the rows that are new, whose ids the route
 * hands to sendNow() after the response. Pass the transaction's session.
 */
export async function enqueue(items: EnqueueInput[], opts: { session?: ClientSession; now?: Date } = {}): Promise<Enqueued[]> {
  if (!items.length) return [];
  const now = opts.now ?? new Date();
  const res = await Notification.bulkWrite(
    items.map((i) => {
      const at = i.at ?? now;
      const doc = {
        type: i.type,
        dedupeKey: i.dedupeKey,
        bookingId: i.bookingId,
        orderId: i.orderId,
        paymentId: i.paymentId,
        receiptId: i.receiptId,
        customerId: i.customerId ?? undefined,
        document: i.document,
        status: 'queued',
        attempts: 0,
        scheduledFor: at,
        nextAttemptAt: at,
        createdBy: i.createdBy,
        resendOf: i.resendOf,
        createdAt: now,
        updatedAt: now,
      };
      const set = Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined));
      return { updateOne: { filter: { dedupeKey: i.dedupeKey }, update: { $setOnInsert: set }, upsert: true } };
    }),
    { session: opts.session, ordered: false, timestamps: false }
  );
  // upsertedIds is keyed by the operation's index in `items`.
  return Object.entries(res.upsertedIds ?? {}).map(([i, id]) => ({ id: String(id), dedupeKey: items[Number(i)]!.dedupeKey }));
}

export const idsOf = (rows: Enqueued[]) => rows.map((r) => r.id);
