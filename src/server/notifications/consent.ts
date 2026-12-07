import 'server-only';
import type { ClientSession, Types } from 'mongoose';
import type { ConsentSource, OptOutReason } from '@/lib/notifications/constants';
import { last4, toE164 } from '@/lib/phone';
import { Customer } from '@/models/Customer';
import { Notification } from '@/models/Notification';
import type { AuditEntry } from '../audit';
import { openField, phoneIndexOf, sealField } from '../customer-pii';
import { ApiFailure } from '../errors';
import type { StoredSettings } from '../settings';

/*
 * WhatsApp consent (docs/whatsapp/plan.md §7). WhatsApp's policy: message only people who opted
 * in, and honour every opt-out. We record when, how (POS, admin, kiosk) and by whom consent was
 * given, which number it is for, and when and why it ended. Every change is audited without the
 * number (its last four digits only). Opting out cancels the customer's queued messages at once.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

interface ConsentRow {
  _id: Types.ObjectId;
  phoneEnc?: string;
  anonymisedAt?: Date;
  mergedInto?: unknown;
  notifications?: { whatsapp?: { optIn?: boolean; phoneEnc?: string; status?: string } };
}

export interface ConsentInput {
  optIn: boolean;
  /** Another number for WhatsApp; empty or absent uses the customer's phone. */
  phone?: string | null;
  source: ConsentSource;
}

const invalid = (message: string) => new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path: ['whatsapp', 'phone'], message }] });

/** Records consent (or a member of staff's opt-out). Returns whether anything changed. */
export async function setWhatsAppConsent(customerId: string | Types.ObjectId, input: ConsentInput, ctx: { actorId?: string; audit: Audit; settings: StoredSettings; session?: ClientSession; now?: Date }): Promise<boolean> {
  const now = ctx.now ?? new Date();
  const id = String(customerId);
  const c = await Customer.findById(id, { phoneEnc: 1, anonymisedAt: 1, mergedInto: 1, notifications: 1 }).session(ctx.session ?? null).lean<ConsentRow>();
  if (!c) throw new ApiFailure('NOT_FOUND', 'That customer no longer exists.');
  if (c.anonymisedAt || c.mergedInto) throw new ApiFailure('INVALID_TRANSITION', 'This customer’s details were deleted or merged, so consent can’t be recorded.', { from: 'anonymised', action: 'whatsapp' });
  const current = c.notifications?.whatsapp;

  if (!input.optIn) {
    if (!current?.optIn) return false;
    await optOut(id, 'staff', { audit: ctx.audit, session: ctx.session, now });
    return true;
  }

  const country = ctx.settings.whatsapp.defaultCountry;
  const main = toE164(openField(id, 'phone', c.phoneEnc), country);
  const typed = input.phone?.trim() ? toE164(input.phone, country) : null;
  if (input.phone?.trim() && !typed) throw invalid('Enter a WhatsApp number that can receive messages, with the country code if it isn’t local.');
  const number = typed ?? main;
  if (!number) throw invalid('This customer’s phone isn’t a valid mobile number. Enter the WhatsApp number to use.');
  const separate = number !== main;

  const before = current?.phoneEnc ? toE164(openField(id, 'whatsapp_phone', current.phoneEnc), country) : main;
  if (current?.optIn && current.status !== 'unreachable' && before === number) return false;

  const $set: Record<string, unknown> = {
    'notifications.whatsapp.optIn': true,
    'notifications.whatsapp.optInAt': now,
    'notifications.whatsapp.optInSource': input.source,
    'notifications.whatsapp.status': 'ok',
  };
  if (ctx.actorId) $set['notifications.whatsapp.optInBy'] = ctx.actorId;
  const $unset: Record<string, 1> = { 'notifications.whatsapp.optOutAt': 1, 'notifications.whatsapp.optOutReason': 1 };
  if (!ctx.actorId) $unset['notifications.whatsapp.optInBy'] = 1;
  if (separate) {
    $set['notifications.whatsapp.phoneEnc'] = sealField(id, 'whatsapp_phone', number);
    $set['notifications.whatsapp.phoneIndex'] = phoneIndexOf(number);
  } else {
    $unset['notifications.whatsapp.phoneEnc'] = 1;
    $unset['notifications.whatsapp.phoneIndex'] = 1;
  }
  await Customer.updateOne({ _id: id }, { $set, $unset }, { session: ctx.session });
  await ctx.audit(
    { action: 'customer.whatsapp.opt_in', entity: 'customer', entityId: id, after: { source: input.source, phoneLast4: last4(number), separateNumber: separate }, ...(current?.optIn ? { meta: { numberChanged: true } } : {}) },
    { session: ctx.session, critical: true }
  );
  return true;
}

/**
 * Ends consent: a STOP reply (`customer_stop`), staff, or a number that can't get WhatsApp
 * (`unreachable`). Queued messages for the customer are cancelled in the same step.
 */
export async function optOut(customerId: string, reason: OptOutReason, ctx: { audit: Audit; session?: ClientSession; now?: Date }): Promise<boolean> {
  const now = ctx.now ?? new Date();
  const r = await Customer.updateOne(
    { _id: customerId, 'notifications.whatsapp.optIn': true },
    { $set: { 'notifications.whatsapp.optIn': false, 'notifications.whatsapp.optOutAt': now, 'notifications.whatsapp.optOutReason': reason } },
    { session: ctx.session }
  );
  if (r.modifiedCount !== 1) return false;
  const cancelled = await Notification.updateMany(
    { customerId, status: 'queued' },
    { $set: { status: 'cancelled', lastError: { code: 'opted_out', title: reason === 'customer_stop' ? 'The customer replied STOP' : 'Consent withdrawn' } } },
    { session: ctx.session }
  );
  await ctx.audit({ action: 'customer.whatsapp.opt_out', entity: 'customer', entityId: customerId, after: { reason }, meta: { cancelledMessages: cancelled.modifiedCount } }, { session: ctx.session, critical: true });
  return true;
}
