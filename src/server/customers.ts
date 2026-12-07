import 'server-only';
import mongoose, { type ClientSession, type QueryFilter, type Types } from 'mongoose';
import { BLOCKING_STATUSES } from '@/lib/constants';
import { dateToDay, dayToDate, type IsoDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Customer, NAME_COLLATION } from '@/models/Customer';
import { Notification } from '@/models/Notification';
import { Order } from '@/models/Order';
import { User } from '@/models/User';
import { WhatsAppInbound } from '@/models/WhatsAppInbound';
import { Wishlist } from '@/models/Wishlist';
import type { BookingSummary, CustomerContact, CustomerDTO, CustomerListItem, CustomerProfile, DuplicateSuggestion, IdProofDTO, MeasurementEntry, Paged } from '@/services/types';
import type { CustomerCreateData, CustomerListParams, CustomerUpdateData, Measurements } from '@/validators/customer';
import type { ConsentSource, OptOutReason } from '@/lib/notifications/constants';
import type { Actor } from './actor';
import type { AuditEntry } from './audit';
import { bookingSummary, loadLedger, moneyBook, orderSummary, type BookingRow, type Ledger } from './booking-money';
import { emailIndexesOf, maskEmail, maskPhone, openField, openProofKey, PII_FIELDS, phoneIndexesOf, phoneIndexOf, sealContact, sealField, sealProofKey, type ContactField } from './customer-pii';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { storeToday } from './product-availability';
import { getStoreSettings } from './settings';
import { log } from './log';
import { objectStore } from './storage';

/*
 * Customers (api-contract §3 B4). Contact details are sealed per customer and field before they
 * reach the database (customer-pii.ts) and leave masked; GET …/contact is the one way to the
 * full values and writes a critical audit row first. Every write copies validated fields one by
 * one and audits field names only, never values. Merged records disappear from every read;
 * erased ones keep their id (orders and bookings still point at it) under "Deleted customer".
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

interface IdProofRow {
  _id: Types.ObjectId;
  kind: IdProofDTO['kind'];
  fileName: string;
  contentType: string;
  size: number;
  storageKeyEnc: string;
  uploadedBy: Types.ObjectId;
  uploadedAt: Date;
}

export interface CustomerRow {
  _id: Types.ObjectId;
  name: string;
  phoneEnc?: string | null;
  phoneIndex?: string | null;
  legacyPhoneIndex?: string | null;
  emailEnc?: string | null;
  emailIndex?: string | null;
  addressEnc?: string | null;
  notes?: string | null;
  measurements?: Measurements | null;
  measuredOn?: Date | null;
  measurementHistory: { measuredOn: Date; values: Measurements; recordedBy?: Types.ObjectId | null; recordedAt?: Date | null }[];
  idProofs: IdProofRow[];
  anonymisedAt?: Date | null;
  retainUntil?: Date | null;
  mergedInto?: Types.ObjectId | null;
  notifications?: { whatsapp?: { optIn?: boolean; optInAt?: Date; optInSource?: ConsentSource; optOutAt?: Date; optOutReason?: OptOutReason; status?: 'ok' | 'unreachable'; phoneEnc?: string } } | null;
  createdAt: Date;
}

/** Records a person can still be found by: not merged away, not erased. */
const LIVE: QueryFilter<CustomerRow> = { mergedInto: { $exists: false }, anonymisedAt: { $exists: false } };
export const ERASED_NAME = 'Deleted customer';

/**
 * `phoneIndex` is in {keys}. The `$type` repeats the unique index's partial filter, without which
 * MongoDB can't use that index and an `$or` around it scans the whole collection (docs/performance).
 */
const phoneMatch = (keys: string[]): QueryFilter<CustomerRow> => ({ phoneIndex: { $in: keys, $type: 'string' } });

/** Any record that still has an id people can open (an erased one stays reachable from its bookings). */
export async function loadCustomer(id: string): Promise<CustomerRow> {
  const c = await Customer.findOne({ _id: id, mergedInto: { $exists: false } }).lean<CustomerRow>();
  if (!c) throw failures.notFound('That customer');
  return c;
}

/* ---------- DTOs ---------- */

/** A masked view of one field; a value that won't open is logged (tampering or a key change) and shown as dots. */
function masked(c: CustomerRow, field: 'phone' | 'email'): string | undefined {
  const sealed = field === 'phone' ? c.phoneEnc : c.emailEnc;
  if (!sealed) return undefined;
  try {
    const v = openField(String(c._id), field, sealed)!;
    return field === 'phone' ? maskPhone(v) : maskEmail(v);
  } catch {
    log('error', 'pii.decrypt_failed', { entity: 'customer', customerId: String(c._id), field });
    return '••••';
  }
}

/** WhatsApp consent as staff see it: on or off, since when, how, and the last four digits of the number it is for. */
function whatsappDto(c: CustomerRow): CustomerDTO['whatsapp'] {
  const wa = c.notifications?.whatsapp;
  if (!wa) return undefined;
  let number: string | undefined;
  try {
    number = wa.phoneEnc ? openField(String(c._id), 'whatsapp_phone', wa.phoneEnc) : openField(String(c._id), 'phone', c.phoneEnc);
  } catch {
    log('error', 'pii.decrypt_failed', { entity: 'customer', customerId: String(c._id), field: 'whatsapp_phone' });
  }
  return {
    optIn: Boolean(wa.optIn),
    status: wa.status ?? 'ok',
    separateNumber: Boolean(wa.phoneEnc),
    ...(number ? { last4: number.replace(/\D/g, '').slice(-4) } : {}),
    ...(wa.optInAt ? { optInAt: wa.optInAt.toISOString() } : {}),
    ...(wa.optInSource ? { optInSource: wa.optInSource } : {}),
    ...(wa.optOutAt ? { optOutAt: wa.optOutAt.toISOString() } : {}),
    ...(wa.optOutReason ? { optOutReason: wa.optOutReason } : {}),
  };
}

export function customerDto(c: CustomerRow): CustomerDTO {
  const phone = masked(c, 'phone');
  const email = masked(c, 'email');
  const whatsapp = whatsappDto(c);
  return {
    id: String(c._id),
    name: c.name,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(c.notes ? { notes: c.notes } : {}),
    ...(c.measurements && Object.keys(c.measurements).length ? { measurements: c.measurements } : {}),
    ...(c.measuredOn ? { measuredOn: dateToDay(c.measuredOn) } : {}),
    ...(phone || email ? { contactMasked: true } : {}),
    ...(whatsapp ? { whatsapp } : {}),
  };
}

async function userRefs(ids: (Types.ObjectId | null | undefined)[]): Promise<(id: Types.ObjectId | null | undefined) => { id: string; name: string }> {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  const rows = unique.length ? await User.find({ _id: { $in: unique } }, { name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>() : [];
  const names = new Map(rows.map((u) => [String(u._id), u.name]));
  return (id) => ({ id: id ? String(id) : '', name: (id && names.get(String(id))) ?? 'Former staff' });
}

function idProofDto(p: IdProofRow, by: (id: Types.ObjectId) => { id: string; name: string }): IdProofDTO {
  return { id: String(p._id), kind: p.kind, fileName: p.fileName, contentType: p.contentType, size: p.size, uploadedBy: by(p.uploadedBy), uploadedAt: p.uploadedAt.toISOString() };
}

/* ---------- duplicates (D-156) ---------- */

const phoneKeys = (c: CustomerRow) => [c.phoneIndex, c.legacyPhoneIndex].filter((k): k is string => Boolean(k));

/** For each row, the other live customers with the same phone (last 10 digits) or email. */
async function duplicateMatches(rows: CustomerRow[]): Promise<Map<string, { other: CustomerRow; matchedOn: ('phone' | 'email')[] }[]>> {
  const phones = [...new Set(rows.flatMap(phoneKeys))];
  const emails = [...new Set(rows.map((c) => c.emailIndex).filter((k): k is string => Boolean(k)))];
  const out = new Map<string, { other: CustomerRow; matchedOn: ('phone' | 'email')[] }[]>();
  if (!phones.length && !emails.length) return out;
  const or: QueryFilter<CustomerRow>[] = [];
  if (phones.length) or.push(phoneMatch(phones), { legacyPhoneIndex: { $in: phones } });
  if (emails.length) or.push({ emailIndex: { $in: emails } });
  const others = await Customer.find({ ...LIVE, $or: or }).lean<CustomerRow[]>();
  for (const c of rows) {
    const mine = new Set(phoneKeys(c));
    const matches = others
      .filter((o) => String(o._id) !== String(c._id))
      .map((o) => ({ other: o, matchedOn: [...(phoneKeys(o).some((k) => mine.has(k)) ? (['phone'] as const) : []), ...(c.emailIndex && o.emailIndex === c.emailIndex ? (['email'] as const) : [])] }))
      .filter((m) => m.matchedOn.length > 0);
    out.set(String(c._id), matches);
  }
  return out;
}

/* ---------- list (D-155) ---------- */

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHONE_LIKE = /^\+?[\d\s()-]+$/;

/**
 * `q`: a whole email (exact, blind index), a whole phone number (exact, the last 10 digits on the
 * blind index; 7+ digits), else part of a name. Contact details are ciphertext, so nothing else
 * can match them (D-291).
 */
export function searchFilter(q: string | undefined): QueryFilter<CustomerRow> {
  if (!q) return {};
  if (q.includes('@')) return { emailIndex: { $in: emailIndexesOf(q) } };
  if (PHONE_LIKE.test(q) && q.replace(/\D/g, '').length >= 7) {
    const keys = phoneIndexesOf(q);
    return { $or: [phoneMatch(keys), { legacyPhoneIndex: { $in: keys } }] };
  }
  return { name: { $regex: escapeRegex(q), $options: 'i' } };
}

/** The stats a list row shows, from the customer's bookings and orders. */
function rowStats(c: CustomerRow, ledger: Ledger, money: ReturnType<typeof moneyBook>, today: IsoDay, duplicateCount: number): CustomerListItem {
  const dto = customerDto(c);
  const id = String(c._id);
  const mine = ledger.bookings.filter((b) => String(b.customerId) === id).map((b) => ({ b, s: bookingSummary(b, money, today, dto) }));
  const live = mine.filter(({ s }) => BLOCKING_STATUSES.includes(s.status));
  const out = mine.find(({ s }) => s.status === 'picked_up');
  const next = mine.filter(({ s }) => s.status === 'reserved' && s.startDate >= today).sort((a, b) => a.s.startDate.localeCompare(b.s.startDate))[0];
  const visits = [
    ...ledger.orders.filter((o) => String(o.customerId) === id).map((o) => o.createdAt.toISOString()),
    ...mine.map(({ b }) => b.pickup?.at?.toISOString() ?? ''),
  ]
    .filter(Boolean)
    .sort();
  const nextDate = out ? out.s.endDate : next?.s.startDate;
  return {
    ...dto,
    bookingCount: mine.length,
    ...(nextDate ? { nextDate } : {}),
    hasItemOut: Boolean(out),
    balanceDue: live.reduce((n, { s }) => n + s.balanceDue, 0),
    depositHeld: mine.reduce((n, { s }) => n + s.depositHeld, 0),
    ...(visits.length ? { lastVisitAt: visits[visits.length - 1] } : {}),
    duplicateCount,
  };
}

async function listItems(rows: CustomerRow[], today: IsoDay): Promise<CustomerListItem[]> {
  const [ledger, dups] = await Promise.all([loadLedger(rows.map((r) => r._id)), duplicateMatches(rows)]);
  const money = moneyBook(ledger);
  return rows.map((c) => rowStats(c, ledger, money, today, dups.get(String(c._id))?.length ?? 0));
}

/** Customers a stats filter can match: those with a booking in these states (narrows before the maths). */
const CANDIDATES: Record<Exclude<CustomerListParams['filter'], undefined | 'no_bookings'>, QueryFilter<BookingRow>> = {
  upcoming: { status: 'reserved' },
  out: { status: 'picked_up' },
  balance_due: { status: { $in: ['reserved', 'picked_up', 'returned'] } },
  deposit_held: { depositTotal: { $gt: 0 } },
};

const MATCHES: Record<keyof typeof CANDIDATES, (c: CustomerListItem) => boolean> = {
  upcoming: (c) => c.nextDate !== undefined && !c.hasItemOut,
  out: (c) => c.hasItemOut,
  balance_due: (c) => c.balanceDue > 0,
  deposit_held: (c) => c.depositHeld > 0,
};

/** GET /api/customers: by name; `filter` narrows on booking stats (D-155). */
export async function listCustomers(query: CustomerListParams): Promise<Paged<CustomerListItem>> {
  const { page, pageSize, filter } = query;
  const where: QueryFilter<CustomerRow> = { ...LIVE, ...searchFilter(query.q) };
  const today = await storeToday();

  if (!filter || filter === 'no_bookings') {
    if (filter === 'no_bookings') where._id = { $nin: await Booking.distinct('customerId') };
    const [rows, total] = await Promise.all([
      Customer.find(where).collation(NAME_COLLATION).sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean<CustomerRow[]>(),
      Customer.countDocuments(where),
    ]);
    return { items: await listItems(rows, today), page, pageSize, total };
  }

  where._id = { $in: await Booking.distinct('customerId', CANDIDATES[filter]) };
  const rows = await Customer.find(where).collation(NAME_COLLATION).sort({ name: 1, _id: 1 }).lean<CustomerRow[]>();
  const items = (await listItems(rows, today)).filter(MATCHES[filter]);
  return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: items.length };
}

/* ---------- profile ---------- */

/** GET /api/customers/[id]: masked contact, ID proofs as metadata only (D-153). */
export async function getCustomerProfile(id: string): Promise<CustomerProfile> {
  // The ledger needs only the id, so it loads alongside the customer (and then who recorded its measurements and proofs).
  const [[c, by], today, ledger] = await Promise.all([
    loadCustomer(id).then(async (c) => [c, await userRefs([...c.measurementHistory.map((m) => m.recordedBy), ...c.idProofs.map((p) => p.uploadedBy)])] as const),
    storeToday(),
    loadLedger([new mongoose.Types.ObjectId(id)]),
  ]);
  const money = moneyBook(ledger);
  const dto = customerDto(c);
  const orders = ledger.orders.filter((o) => String(o.customerId) === id);
  const bookings = ledger.bookings.map((b) => bookingSummary(b, money, today, dto));
  return {
    customer: dto,
    createdAt: c.createdAt.toISOString(),
    measurementHistory: [...c.measurementHistory]
      .sort((a, b) => b.measuredOn.getTime() - a.measuredOn.getTime())
      .map((m): MeasurementEntry => ({ measuredOn: dateToDay(m.measuredOn), values: m.values, recordedBy: by(m.recordedBy), recordedAt: (m.recordedAt ?? m.measuredOn).toISOString() })),
    idProofs: c.idProofs.map((p) => idProofDto(p, by)),
    orders: orders.map((o) => orderSummary(o, money, c.name)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    bookings: bookings.sort((a, b) => b.startDate.localeCompare(a.startDate)),
    totalSpend: money.spend(new Set(orders.map((o) => String(o._id)))),
    depositHeld: bookings.reduce((n, b) => n + b.depositHeld, 0),
    balanceDue: bookings.reduce((n, b) => n + (BLOCKING_STATUSES.includes(b.status) ? b.balanceDue : 0), 0),
  };
}

/** GET /api/customers/[id]/bookings (the B4 prompt): newest start first. */
export async function customerBookings(id: string, page: number, pageSize: number): Promise<Paged<BookingSummary>> {
  const [c, today, ledger] = await Promise.all([loadCustomer(id), storeToday(), loadLedger([new mongoose.Types.ObjectId(id)])]);
  const money = moneyBook(ledger);
  const dto = customerDto(c);
  const all = ledger.bookings.map((b) => bookingSummary(b, money, today, dto)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return { items: all.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: all.length };
}

/** GET /api/customers/[id]/duplicates (D-156). */
export async function customerDuplicates(id: string): Promise<{ items: DuplicateSuggestion[] }> {
  const c = await loadCustomer(id);
  if (c.anonymisedAt) return { items: [] };
  const matches = (await duplicateMatches([c])).get(id) ?? [];
  if (!matches.length) return { items: [] };
  const counts = await Booking.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { customerId: { $in: matches.map((m) => m.other._id) } } }, { $group: { _id: '$customerId', n: { $sum: 1 } } }]);
  const countOf = new Map(counts.map((r) => [String(r._id), r.n]));
  return { items: matches.map((m) => ({ customer: customerDto(m.other), matchedOn: m.matchedOn, bookingCount: countOf.get(String(m.other._id)) ?? 0 })) };
}

/* ---------- full contact (customers:read_pii) ---------- */

/** GET /api/customers/[id]/contact: the full values, after a critical audit row (no row, no values). */
export async function customerContact(id: string, audit: Audit): Promise<CustomerContact> {
  const c = await loadCustomer(id);
  await audit({ action: 'customer.contact.view', entity: 'customer', entityId: id }, { critical: true });
  const out: CustomerContact = {};
  for (const field of ['phone', 'email', 'address'] as const) {
    const v = openField(id, field, c[`${field}Enc`]);
    if (v) out[field] = v;
  }
  return out;
}

/* ---------- create / update ---------- */

function duplicatePhone(other: { _id: unknown; name: string }) {
  return new ApiFailure('DUPLICATE_PHONE', `${other.name} already has this number.`, { customerId: String(other._id), name: other.name, field: 'phone' });
}

/** One phone number, one customer (D-125): the last 10 digits, legacy duplicates included. */
async function assertPhoneFree(phone: string, exceptId?: string, session?: ClientSession) {
  const keys = phoneIndexesOf(phone);
  const other = await Customer.findOne({ ...(exceptId ? { _id: { $ne: exceptId } } : {}), ...LIVE, $or: [phoneMatch(keys), { legacyPhoneIndex: { $in: keys } }] }, { name: 1 })
    .session(session ?? null)
    .lean<{ _id: Types.ObjectId; name: string }>();
  if (other) throw duplicatePhone(other);
}

const isPhoneIndexClash = (e: unknown) => (e as { code?: number; keyPattern?: Record<string, unknown> } | null)?.code === 11000 && Boolean((e as { keyPattern?: Record<string, unknown> }).keyPattern?.phoneIndex);

/** The unique index won a race the lookup missed: answer like the lookup would have. */
async function rethrowPhoneClash(e: unknown, phone: string | undefined, exceptId?: string): Promise<never> {
  if (phone && isPhoneIndexClash(e)) {
    await assertPhoneFree(phone, exceptId);
    throw duplicatePhone({ _id: '', name: 'Another customer' });
  }
  throw e;
}

const cleanMeasurements = (m: Measurements | undefined) => {
  const values = Object.fromEntries(Object.entries(m ?? {}).filter(([k, v]) => k !== 'measuredOn' && typeof v === 'number')) as Measurements;
  return Object.keys(values).length ? values : undefined;
};

/** POST /api/customers (P-01 quick add, P-13). */
export async function createCustomer(input: CustomerCreateData, audit: Audit): Promise<{ customer: CustomerDTO }> {
  await assertPhoneFree(input.phone);
  const _id = new mongoose.Types.ObjectId();
  const id = String(_id);
  const { set } = sealContact(id, { phone: input.phone, email: input.email, address: input.address });
  const measurements = cleanMeasurements(input.measurements);
  const fields = ['name', 'phone', ...(input.email ? ['email'] : []), ...(input.address ? ['address'] : []), ...(input.notes ? ['notes'] : []), ...(measurements ? ['measurements'] : [])];
  const today = measurements ? await storeToday() : undefined;
  try {
    await withTransaction(async (session) => {
      await Customer.create([{ _id, name: input.name, ...set, ...(input.notes ? { notes: input.notes } : {}), ...(measurements ? { measurements, measuredOn: dayToDate(today!) } : {}) }], { session });
      await audit({ action: 'customer.create', entity: 'customer', entityId: id, meta: { fields } }, { session });
    });
  } catch (e) {
    await rethrowPhoneClash(e, input.phone);
  }
  return { customer: customerDto(await loadCustomer(id)) };
}

/**
 * PATCH /api/customers/[id]. `email: ''`, `notes: ''` and `address: ''` clear them. A phone with
 * the same last 10 digits only rewrites how it's written (the record keeps its index, so a legacy
 * duplicate can still be edited). New measurements become current when they're the newest day;
 * the previous set moves to the history (D-152). The audit row names the fields, never values.
 */
export async function updateCustomer(id: string, input: CustomerUpdateData, actor: Actor, audit: Audit): Promise<CustomerProfile> {
  const c = await loadCustomer(id);
  if (c.anonymisedAt) throw new ApiFailure('INVALID_TRANSITION', 'This customer’s details were deleted, so the record can’t be edited.', { from: 'anonymised', action: 'update' });
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  const changed: string[] = [];

  if (input.name !== undefined && input.name !== c.name) {
    $set.name = input.name;
    changed.push('name');
  }

  const current = (field: Exclude<ContactField, 'whatsapp_phone'>) => openField(id, field, c[`${field}Enc`]) ?? '';
  let phoneForClash: string | undefined;
  if (input.phone !== undefined && input.phone !== current('phone')) {
    if (phoneIndexOf(input.phone) === (c.phoneIndex ?? c.legacyPhoneIndex)) {
      $set.phoneEnc = sealField(id, 'phone', input.phone);
    } else {
      await assertPhoneFree(input.phone, id);
      const { set, unset } = sealContact(id, { phone: input.phone });
      Object.assign($set, set);
      for (const k of unset) $unset[k] = 1;
      phoneForClash = input.phone;
    }
    changed.push('phone');
  }
  for (const field of ['email', 'address'] as const) {
    const v = input[field];
    if (v === undefined || v === current(field)) continue;
    const { set, unset } = sealContact(id, { [field]: v });
    Object.assign($set, set);
    for (const k of unset) $unset[k] = 1;
    changed.push(field);
  }
  if (input.notes !== undefined && input.notes !== (c.notes ?? '')) {
    if (input.notes) $set.notes = input.notes;
    else $unset.notes = 1;
    changed.push('notes');
  }

  if (input.measurements) {
    const { measuredOn } = input.measurements;
    const today = await storeToday();
    if (measuredOn > today) throw new ApiFailure('VALIDATION_FAILED', 'Measurements can’t be from the future.', { issues: [{ code: 'custom', path: ['measurements', 'measuredOn'], message: 'Choose today or an earlier day.' }] });
    const values = cleanMeasurements(input.measurements)!;
    const now = new Date();
    const by = actor.type === 'user' ? new mongoose.Types.ObjectId(actor.id) : undefined;
    // The set that was current moves to the history, recorded now by this actor.
    const entries = [
      ...c.measurementHistory,
      ...(c.measurements && c.measuredOn ? [{ measuredOn: c.measuredOn, values: c.measurements, recordedBy: by, recordedAt: now }] : []),
      { measuredOn: dayToDate(measuredOn), values, recordedBy: by, recordedAt: now },
    ].sort((a, b) => a.measuredOn.getTime() - b.measuredOn.getTime());
    const latest = entries.pop()!;
    $set.measurementHistory = entries.map((e) => ({ measuredOn: e.measuredOn, values: e.values, recordedBy: e.recordedBy ?? undefined, recordedAt: e.recordedAt ?? e.measuredOn }));
    $set.measurements = latest.values;
    $set.measuredOn = latest.measuredOn;
    changed.push('measurements');
  }

  if (changed.length) {
    try {
      await withTransaction(async (session) => {
        await Customer.updateOne({ _id: id }, { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) }, { session });
        await audit({ action: 'customer.update', entity: 'customer', entityId: id, meta: { fields: changed } }, { session });
      });
    } catch (e) {
      await rethrowPhoneClash(e, phoneForClash, id);
    }
  }
  return getCustomerProfile(id);
}

/* ---------- erasure and merge (Admin, step-up) ---------- */

/**
 * DELETE /api/customers/[id] (the B4 prompt, D-295): personal fields and ID-proof files go;
 * orders, bookings, payments and receipts stay for the books until `retainUntil`
 * (settings.privacy). Refused while the customer has a booking reserved or out, a balance due or
 * a deposit held, so nobody is erased mid-rental. Kiosk wishlists with the same number lose the
 * name and number too. Repeating it is harmless (204).
 */
export async function eraseCustomer(id: string, audit: Audit): Promise<null> {
  const c = await loadCustomer(id);
  if (c.anonymisedAt) return null;
  const ledger = await loadLedger([c._id]);
  const money = moneyBook(ledger);
  const open = ledger.bookings.filter((b) => b.status === 'reserved' || b.status === 'picked_up');
  const owed = ledger.bookings.some((b) => {
    const t = money.booking(b);
    return (BLOCKING_STATUSES.includes(b.status) && t.balanceDue > 0) || t.depositHeld > 0;
  });
  if (open.length || owed) {
    throw new ApiFailure('INVALID_TRANSITION', open.length ? 'This customer has a booking reserved or out. Finish or cancel it first.' : 'Settle the balance and the deposit before deleting this customer.', {
      from: open.length ? 'open_booking' : 'money_outstanding',
      action: 'delete',
    });
  }

  const years = (await getStoreSettings({ fresh: true })).privacy.financialRetentionYears;
  const now = new Date();
  const retainUntil = new Date(now);
  retainUntil.setUTCFullYear(retainUntil.getUTCFullYear() + years);
  const proofKeys = c.idProofs.map((p) => openProofKey(id, String(p._id), p.storageKeyEnc));
  const phone = openField(id, 'phone', c.phoneEnc);

  await withTransaction(async (session) => {
    const r = await Customer.updateOne(
      { _id: id, anonymisedAt: { $exists: false } },
      {
        $set: { name: ERASED_NAME, anonymisedAt: now, retainUntil, measurementHistory: [], idProofs: [] },
        $unset: { ...Object.fromEntries(PII_FIELDS.map((f) => [f, 1])), notes: 1, measurements: 1, measuredOn: 1 },
      },
      { session }
    );
    if (r.modifiedCount !== 1) return; // erased by a parallel request
    // ID details written at pickup describe the person, not the money.
    await Booking.updateMany({ customerId: id, 'pickup.idNote': { $exists: true } }, { $unset: { 'pickup.idNote': 1 } }, { session });
    if (phone) await Wishlist.updateMany({ phoneIndex: { $in: phoneIndexesOf(phone) } }, { $set: { customerName: ERASED_NAME }, $unset: { phoneEnc: 1, phoneIndex: 1 } }, { session });
    // WhatsApp (docs/whatsapp/plan.md §7): nothing more goes out, and the replies they sent go.
    await Notification.updateMany({ customerId: id, status: 'queued' }, { $set: { status: 'cancelled', lastError: { code: 'erased', title: 'Customer details deleted' } } }, { session });
    await WhatsAppInbound.deleteMany({ customerId: id }, { session });
    await audit({ action: 'customer.delete', entity: 'customer', entityId: id, meta: { idProofs: proofKeys.length, retainUntil: retainUntil.toISOString(), bookingsKept: ledger.bookings.length, ordersKept: ledger.orders.length } }, { session });
  });

  // Files go after the commit: a failed delete leaves an orphan to clean up, never a record pointing at nothing.
  const store = await objectStore();
  await Promise.all(
    proofKeys.map((key) => store.delete('private', key).catch(() => log('error', 'storage.delete_failed', { kind: 'id_proof', customerId: id })))
  );
  return null;
}

/**
 * POST /api/customers/[id]/merge: this record folds into `intoId`. Its bookings and orders move
 * across; the survivor keeps its own contact details and takes the duplicate's only where it has
 * none; ID proofs are re-sealed for the survivor; the measurement histories join (newest day is
 * current); notes are joined. The duplicate stays as a tombstone (`mergedInto`) without personal
 * data, so old links answer 404 instead of a stale copy. One transaction, one audit row.
 */
export async function mergeCustomer(id: string, intoId: string, actor: Actor, audit: Audit): Promise<CustomerProfile> {
  if (id === intoId) throw new ApiFailure('INVALID_TRANSITION', 'Choose a different customer to merge into.', { from: 'same', action: 'merge' });
  const [src, dst] = await Promise.all([loadCustomer(id), loadCustomer(intoId)]);
  if (src.anonymisedAt || dst.anonymisedAt) throw new ApiFailure('INVALID_TRANSITION', 'A deleted customer can’t be merged.', { from: 'anonymised', action: 'merge' });

  const fill: { phone?: string; email?: string; address?: string } = {};
  for (const field of ['phone', 'email', 'address'] as const) {
    const mine = openField(intoId, field, dst[`${field}Enc`]);
    const theirs = openField(id, field, src[`${field}Enc`]);
    if (!mine && theirs) fill[field] = theirs;
  }
  const { set: contactSet, unset: contactUnset } = sealContact(intoId, fill);
  // The survivor was the legacy copy of the duplicate's number: it becomes the holder.
  if (!fill.phone && dst.legacyPhoneIndex && dst.legacyPhoneIndex === src.phoneIndex) {
    contactSet.phoneIndex = dst.legacyPhoneIndex;
    contactUnset.push('legacyPhoneIndex');
  }
  if (fill.phone && src.legacyPhoneIndex && !src.phoneIndex) {
    // The duplicate's number was itself a legacy copy (someone else holds it): keep it legacy.
    delete contactSet.phoneIndex;
    Object.assign(contactSet, { legacyPhoneIndex: src.legacyPhoneIndex });
    contactUnset.splice(contactUnset.indexOf('legacyPhoneIndex'), 1);
  }

  const proofs = src.idProofs.map((p) => ({ ...p, storageKeyEnc: sealProofKey(intoId, String(p._id), openProofKey(id, String(p._id), p.storageKeyEnc)) }));
  const history = [
    ...dst.measurementHistory,
    ...src.measurementHistory,
    ...(dst.measurements && dst.measuredOn ? [{ measuredOn: dst.measuredOn, values: dst.measurements }] : []),
    ...(src.measurements && src.measuredOn ? [{ measuredOn: src.measuredOn, values: src.measurements }] : []),
  ].sort((a, b) => a.measuredOn.getTime() - b.measuredOn.getTime());
  const latest = history.pop();
  const notes = [dst.notes, src.notes && src.notes !== dst.notes ? src.notes : undefined].filter(Boolean).join('\n').slice(0, 1000);

  await withTransaction(async (session) => {
    // Free the duplicate's unique phone index before the survivor may take it.
    const r = await Customer.updateOne(
      { _id: id, ...LIVE },
      { $set: { name: 'Merged customer', mergedInto: dst._id, measurementHistory: [], idProofs: [] }, $unset: { ...Object.fromEntries(PII_FIELDS.map((f) => [f, 1])), notes: 1, measurements: 1, measuredOn: 1 } },
      { session }
    );
    if (r.modifiedCount !== 1) throw failures.notFound('That customer');
    const $unset = Object.fromEntries(contactUnset.map((k) => [k, 1]));
    const s = await Customer.updateOne(
      { _id: intoId, ...LIVE },
      {
        $set: {
          ...contactSet,
          ...(notes ? { notes } : {}),
          ...(latest ? { measurements: latest.values, measuredOn: latest.measuredOn, measurementHistory: history.map((h) => ({ recordedBy: undefined, recordedAt: h.measuredOn, ...h })) } : {}),
        },
        ...(Object.keys($unset).length ? { $unset } : {}),
        ...(proofs.length ? { $push: { idProofs: { $each: proofs } } } : {}),
      },
      { session }
    );
    if (s.matchedCount !== 1) throw failures.notFound('That customer');
    const bookings = await Booking.updateMany({ customerId: id }, { $set: { customerId: dst._id } }, { session });
    const orders = await Order.updateMany({ customerId: id }, { $set: { customerId: dst._id } }, { session });
    await audit(
      {
        action: 'customer.merge',
        entity: 'customer',
        entityId: intoId,
        meta: { mergedId: id, bookings: bookings.modifiedCount, orders: orders.modifiedCount, idProofs: proofs.length, filled: Object.keys(fill), by: actor.type === 'user' ? actor.id : undefined },
      },
      { session }
    );
  }).catch((e: unknown) => rethrowPhoneClash(e, fill.phone, intoId));
  return getCustomerProfile(intoId);
}
