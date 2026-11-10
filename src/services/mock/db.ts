import type { z } from 'zod';
import { auth } from '@/lib/auth';
import { BLOCKING_STATUSES } from '@/lib/booking-status';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { addDays, diffDays, eachDay, toStoreDay, type IsoDay } from '@/lib/day';
import { docNumber, type DocSeries } from '@/lib/doc-numbers';
import { ApiError } from '../errors';
import type { AuditDTO, BookingCollision, BookingDetailResponse, BookingDTO, BookingSummary, CustomerDTO, OrderDTO, OrderSummary, PaymentDTO, ReceiptDTO, ReturnRecordDTO } from '../types';
import { effectiveWindow, usedOn, type CartCheckProduct } from './availability';
import { buildSeed, oid, type MockAudit, type MockBooking, type MockCustomer, type MockDb, type MockOrder, type MockPayment, type MockReceipt } from './fixtures';
import { isScenario } from './scenario';

/*
 * In-memory store for mock mode. Built on first use in the browser and kept for the
 * tab's lifetime (a full reload re-seeds it). Derived values (balances, summaries)
 * are computed here so every mock service agrees.
 */

let db: MockDb | null = null;

export function mockDb(): MockDb {
  if (!db) db = buildSeed(new Date(), { bulk: isScenario('bulk') });
  // Roll "today" forward if the tab stays open past midnight.
  db.today = toStoreDay(new Date(), db.settings.timezone);
  return db;
}

export function resetMockDb() {
  db = null;
}

export function nextId(kind: number) {
  const d = mockDb();
  d.counters.id += 1;
  return oid(kind, d.counters.id);
}

/**
 * The next number in a series (D-18, D-193), issued inside the commit like the Counter's
 * atomic `$inc`. Sale invoices use the editable settings.invoice.nextNumber; bookings and
 * receipts keep their own per-year counters.
 */
export function issueNumber(series: DocSeries): string {
  const d = mockDb();
  const s = d.settings;
  const year = d.today.slice(0, 4);
  if (series === 'invoice') {
    const seq = s.invoice.nextNumber;
    s.invoice.nextNumber += 1;
    s.invoiceMinNextNumber = s.invoice.nextNumber;
    return docNumber(s.invoice, 'invoice', year, seq);
  }
  const counter = d.counters[series];
  const seq = (counter[year] ?? 0) + 1;
  counter[year] = seq;
  return docNumber(s.invoice, series, year, seq);
}

/**
 * D-192: one receipt for the money a single action took in on a booking. Payments out
 * (refunds) and deposit offsets aren't billed; with nothing in, there's no receipt.
 */
export function issueReceipt(b: MockBooking, payments: MockPayment[], takenById: string): ReceiptDTO | undefined {
  const billed = payments.filter((p) => p.direction === 'in' && p.amount > 0 && p.method !== DEPOSIT_OFFSET_METHOD);
  if (!billed.length) return undefined;
  const r: MockReceipt = { id: nextId(8), number: issueNumber('receipt'), bookingId: b.id, orderId: b.orderId, at: billed[0]!.at, takenById };
  mockDb().receipts.push(r);
  for (const p of billed) p.receiptId = r.id;
  return receiptDTO(r);
}

export function receiptDTO(r: MockReceipt): ReceiptDTO {
  const d = mockDb();
  const ps = d.payments.filter((p) => p.receiptId === r.id).map(paymentDTO);
  const b = d.bookings.find((x) => x.id === r.bookingId);
  return { id: r.id, number: r.number, bookingId: r.bookingId, bookingNumber: b?.bookingNumber ?? '', at: r.at, takenBy: userRef(r.takenById), payments: ps, total: ps.reduce((n, p) => n + p.amount, 0) };
}

/** The signed-in user, for actor-dependent rules (self-protection, Staff money redaction). */
export async function currentActor() {
  const session = await auth.getSession();
  if (!session) throw new ApiError('UNAUTHENTICATED', 'Your session has ended. Sign in again.', 401);
  return session.user;
}

export async function requireAdmin() {
  const actor = await currentActor();
  if (actor.role !== 'admin') throw new ApiError('FORBIDDEN', 'Only an admin can do this.', 403, { required: ['admin'] });
  return actor;
}

/** Parses a request body like the route handlers will (VALIDATION_FAILED with the issues). */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError('VALIDATION_FAILED', parsed.error.issues[0]!.message, 400, { issues: parsed.error.issues });
  return parsed.data;
}

export const notFound = (what: string) => new ApiError('NOT_FOUND', `That ${what} doesn’t exist any more.`, 404);

/* ---------- derived values ---------- */

const sum = (ps: MockPayment[], kind: MockPayment['kind'], dir: 'in' | 'out') => ps.filter((p) => p.kind === kind && p.direction === dir).reduce((n, p) => n + p.amount, 0);

/**
 * A booking's money (Phase 7): charges are the rental plus extension fees plus each return's
 * late fee and damage charge; paid is what came in for those minus refunds. Deposits are
 * apart: held = taken − refunded − used to pay charges (D-151).
 */
export function bookingMoney(b: MockBooking) {
  const d = mockDb();
  const ps = d.payments.filter((p) => p.bookingId === b.id);
  const rs = d.returns.filter((r) => r.bookingId === b.id);
  const rentalTotal = b.lines.reduce((n, l) => n + l.lineTotal, 0);
  const extensionFees = (b.extensions ?? []).reduce((n, e) => n + e.fee, 0);
  const lateFees = rs.reduce((n, r) => n + r.lateFee, 0);
  const damageCharges = rs.reduce((n, r) => n + r.damageCharge, 0);
  const depositDue = b.lines.reduce((n, l) => n + l.depositAmount, 0);
  const paid = sum(ps, 'rental', 'in') + sum(ps, 'extension_fee', 'in') + sum(ps, 'late_fee', 'in') + sum(ps, 'damage_charge', 'in') - sum(ps, 'refund', 'out');
  const depositTaken = sum(ps, 'deposit', 'in');
  const depositOut = sum(ps, 'deposit_refund', 'out');
  const depositRefunded = ps.filter((p) => p.kind === 'deposit_refund' && p.method !== DEPOSIT_OFFSET_METHOD).reduce((n, p) => n + p.amount, 0);
  const charges = rentalTotal + extensionFees + lateFees + damageCharges;
  const balanceDue = b.status === 'cancelled' ? 0 : Math.max(0, charges - paid);
  return { rentalTotal, extensionFees, lateFees, damageCharges, paid, depositDue, depositHeld: depositTaken - depositOut, depositRefunded, balanceDue, charges };
}

/** Latest end among lines still out (all lines before pickup). */
export function openEnd(b: MockBooking) {
  const open = b.lines.filter((l) => !l.returnedAt);
  const lines = open.length ? open : b.lines;
  return lines.reduce((m, l) => (l.endDate > m ? l.endDate : m), lines[0]!.endDate);
}

export function summarizeBooking(b: MockBooking): BookingSummary {
  const d = mockDb();
  const customer = d.customers.find((c) => c.id === b.customerId);
  const startDate = b.lines.reduce((m, l) => (l.startDate < m ? l.startDate : m), b.lines[0]!.startDate);
  const endDate = b.lines.reduce((m, l) => (l.endDate > m ? l.endDate : m), b.lines[0]!.endDate);
  const due = openEnd(b);
  const overdue = b.status === 'picked_up' && due < d.today ? diffDays(due, d.today) : undefined;
  const { balanceDue, depositHeld } = bookingMoney(b);
  return {
    id: b.id,
    bookingNumber: b.bookingNumber,
    customerName: customer?.name ?? 'Unknown customer',
    status: b.status,
    startDate,
    endDate,
    itemCount: b.lines.reduce((n, l) => n + l.qty, 0),
    ...(overdue ? { overdueDays: overdue } : {}),
    orderId: b.orderId,
    customerId: b.customerId,
    customerPhone: customer?.phone,
    firstItemName: b.lines[0]!.name,
    balanceDue,
    depositHeld,
    createdAt: b.createdAt,
  };
}

export const userRef = (id: string) => (id === 'system' ? { id, name: 'Automatic' } : { id, name: mockDb().users.find((u) => u.id === id)?.name ?? 'Former staff' });

export function customerDTO(c: MockCustomer): CustomerDTO {
  const { createdAt: _c, measurementHistory: _m, idProofs: _i, ...dto } = c;
  return structuredClone(dto);
}

export function bookingDetail(b: MockBooking): BookingDTO {
  const d = mockDb();
  const c = d.customers.find((x) => x.id === b.customerId);
  const { charges: _charges, ...money } = bookingMoney(b);
  return {
    id: b.id,
    orderId: b.orderId,
    bookingNumber: b.bookingNumber,
    customer: c ? customerDTO(c) : { id: b.customerId, name: 'Unknown customer' },
    status: b.status,
    lines: b.lines.map((l) => ({ ...l })),
    extensions: (b.extensions ?? []).map(({ byId, ...e }) => ({ ...e, by: userRef(byId) })),
    ...money,
    createdAt: b.createdAt,
    pickedUpAt: b.pickedUpAt,
    notes: b.notes,
    ...(b.pickup ? { pickup: pickupDTO(b.pickup) } : {}),
    ...(b.cancellation ? { cancellation: { at: b.cancellation.at, reason: b.cancellation.reason, note: b.cancellation.note, by: userRef(b.cancellation.byId) } } : {}),
    completedAt: b.completedAt,
  };
}

function pickupDTO({ byId, ...rest }: NonNullable<MockBooking['pickup']>) {
  return { ...structuredClone(rest), by: userRef(byId) };
}

export function auditDTO(a: MockAudit): AuditDTO {
  const actor = userRef(a.actorId);
  return { at: a.at, actor: { type: a.actorId === 'system' ? 'system' : 'user', ...actor }, action: a.action, entity: a.entity, entityId: a.entityId, before: a.before, after: a.after, reason: a.reason };
}

/** Appends to the audit log (append-only, api-contract §1). */
export function audit(entry: Omit<MockAudit, 'at'> & { at?: string }) {
  mockDb().audit.push({ at: new Date().toISOString(), ...entry });
}

/**
 * Later bookings this booking now starves (E3, E5): units of its products run short on some
 * day of the other booking's window, counting overdue items as still out (D-89).
 */
export function collisionsFor(b: MockBooking): BookingCollision[] {
  const d = mockDb();
  if (!BLOCKING_STATUSES.includes(b.status)) return [];
  const out: BookingCollision[] = [];
  const seen = new Set<string>();
  for (const line of b.lines) {
    const p = d.products.find((x) => x.id === line.productId);
    if (!p) continue;
    const mine = effectiveWindow(line, b.status, d.today);
    for (const other of d.bookings) {
      if (other.id === b.id || !BLOCKING_STATUSES.includes(other.status) || seen.has(other.id)) continue;
      const theirs = other.lines.find((l) => l.productId === p.id && l.blockedFrom > line.blockedFrom);
      if (!theirs) continue;
      const w = effectiveWindow(theirs, other.status, d.today);
      const from = w.blockedFrom > mine.blockedFrom ? w.blockedFrom : mine.blockedFrom;
      const until = w.blockedUntil < mine.blockedUntil ? w.blockedUntil : mine.blockedUntil;
      if (from > until) continue;
      const short = eachDay(from < d.today ? d.today : from, until).find((day) => usedOn(p.id, d.bookings, day, d.today) > p.usableQty);
      if (!short) continue;
      seen.add(other.id);
      out.push({ productId: p.id, productName: p.name, booking: summarizeBooking(other), day: short });
    }
  }
  return out;
}

export function returnDTO(r: MockDb['returns'][number]): ReturnRecordDTO {
  const { bookingId: _b, processedById, ...rest } = r;
  return { ...structuredClone(rest), processedBy: userRef(processedById) };
}

/** GET /api/bookings/[id]: also what every action returns. */
export function bookingResponse(b: MockBooking): BookingDetailResponse {
  const d = mockDb();
  const paymentIds = new Set(d.payments.filter((p) => p.bookingId === b.id).map((p) => p.id));
  return {
    booking: bookingDetail(b),
    payments: d.payments.filter((p) => p.bookingId === b.id).map(paymentDTO),
    receipts: d.receipts.filter((r) => r.bookingId === b.id).map(receiptDTO),
    returns: d.returns.filter((r) => r.bookingId === b.id).map(returnDTO),
    audit: d.audit.filter((a) => (a.entity === 'booking' && a.entityId === b.id) || (a.entity === 'payment' && paymentIds.has(a.entityId))).map(auditDTO),
    collisions: collisionsFor(b),
  };
}

/** T7a: a booking in cleaning completes by itself once its last cleaning day has passed. */
export function autoComplete(b: MockBooking, today: IsoDay) {
  if (b.status !== 'returned') return;
  const until = b.lines.reduce((m, l) => (l.blockedUntil > m ? l.blockedUntil : m), b.lines[0]!.blockedUntil);
  if (today <= until) return;
  b.status = 'completed';
  b.completedAt = new Date().toISOString();
  audit({ actorId: 'system', action: 'booking.complete', entity: 'booking', entityId: b.id, before: { status: 'returned' }, after: { status: 'completed' }, reason: 'Cleaning days ended' });
}

export function paymentDTO(p: MockPayment): PaymentDTO {
  const receipt = p.receiptId ? mockDb().receipts.find((r) => r.id === p.receiptId) : undefined;
  return { id: p.id, kind: p.kind, direction: p.direction, amount: p.amount, method: p.method, ...(p.reference ? { reference: p.reference } : {}), takenBy: userRef(p.takenById), at: p.at, ...(receipt ? { receiptNumber: receipt.number } : {}) };
}

function orderMoney(o: MockOrder) {
  const d = mockDb();
  const ps = d.payments.filter((p) => p.orderId === o.id);
  const bs = d.bookings.filter((b) => o.bookingIds.includes(b.id));
  const saleTotal = o.saleLines.reduce((n, l) => n + l.unitPrice * l.qty - l.discount, 0);
  const rentalTotal = bs.reduce((n, b) => n + bookingMoney(b).rentalTotal, 0);
  const depositDue = bs.reduce((n, b) => n + bookingMoney(b).depositDue, 0);
  // Fees added after checkout (extensions, late returns, damage) belong to the order too.
  const extras = bs.reduce((n, b) => {
    const m = bookingMoney(b);
    return n + m.extensionFees + m.lateFees + m.damageCharges;
  }, 0);
  const total = (o.totals?.total ?? saleTotal + rentalTotal) + extras;
  const paid = (['sale', 'rental', 'extension_fee', 'late_fee', 'damage_charge'] as const).reduce((n, k) => n + sum(ps, k, 'in'), 0) - sum(ps, 'refund', 'out');
  const depositHeld = sum(ps, 'deposit', 'in') - sum(ps, 'deposit_refund', 'out');
  return { total, paid, depositDue, depositHeld, balanceDue: o.status === 'void' ? 0 : Math.max(0, total - paid) };
}

export function summarizeOrder(o: MockOrder): OrderSummary {
  const d = mockDb();
  const m = orderMoney(o);
  return {
    id: o.id,
    kind: o.kind,
    number: o.number,
    customerName: d.customers.find((c) => c.id === o.customerId)?.name,
    total: m.total,
    balanceDue: m.balanceDue,
    status: o.status,
    createdAt: o.createdAt,
    bookingCount: o.bookingIds.length,
    ...(o.kind === 'rental' && o.bookingIds[0] ? { bookingId: o.bookingIds[0] } : {}),
  };
}

export function orderDetail(o: MockOrder): OrderDTO {
  const d = mockDb();
  const m = orderMoney(o);
  const c = d.customers.find((x) => x.id === o.customerId);
  const customer: CustomerDTO | undefined = c ? customerDTO(c) : undefined;
  const creator = d.users.find((u) => u.id === o.createdById);
  return {
    id: o.id,
    kind: o.kind,
    number: o.number,
    status: o.status,
    customer,
    saleLines: o.saleLines.map((l) => ({ ...l })),
    bookingIds: [...o.bookingIds],
    totals: o.totals ? { ...o.totals } : { subtotal: m.total, discount: 0, tax: 0, total: m.total, depositDue: m.depositDue },
    paid: m.paid,
    balanceDue: m.balanceDue,
    depositHeld: m.depositHeld,
    createdBy: { id: o.createdById, name: creator?.name ?? 'Former staff' },
    createdAt: o.createdAt,
  };
}

/** Products as the availability check sees them, with the buffer a new line would snapshot. */
export function checkProducts(): Map<string, CartCheckProduct> {
  const d = mockDb();
  return new Map(d.products.map((p) => [p.id, { id: p.id, status: p.status, rentable: p.rentable, sellable: p.sellable, usableQty: p.usableQty, bufferDays: p.bufferDays ?? d.settings.rental.defaultBufferDays }]));
}

/** Monday of the store-local week containing `day`. */
export function weekStart(day: string) {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}

/** Case-insensitive match on any of the given fields. */
export function matches(q: string | undefined, ...fields: (string | undefined)[]) {
  const needle = q?.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, '');
  return fields.some((f) => {
    if (!f) return false;
    const hay = f.toLowerCase();
    return hay.includes(needle) || (digits.length >= 4 && hay.replace(/\D/g, '').includes(digits));
  });
}
