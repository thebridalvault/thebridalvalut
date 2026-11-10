import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { BLOCKING_STATUSES } from '@/lib/booking-status';
import { ID_PROOF_MAX_BYTES, ID_PROOF_TYPES, phoneKey } from '@/lib/customer-constants';
import { customerCreateSchema, customerUpdateSchema } from '@/validators/customer';
import { ApiError } from '../errors';
import type { CustomersService } from '../customers';
import type { CustomerListItem, CustomerProfile, DuplicateSuggestion } from '../types';
import { audit, bookingMoney, currentActor, customerDTO, matches, mockDb, nextId, notFound, parseInput, summarizeBooking, summarizeOrder, userRef } from './db';
import type { MockCustomer } from './fixtures';
import { clone, paginate, simulate } from './scenario';


/** D-156: other customers sharing the last 10 phone digits or the email. */
function duplicatesOf(c: MockCustomer): DuplicateSuggestion[] {
  const d = mockDb();
  return d.customers
    .filter((o) => o.id !== c.id)
    .map((o) => ({ o, matchedOn: [...(c.phone && phoneKey(o.phone) === phoneKey(c.phone) ? (['phone'] as const) : []), ...(c.email && o.email === c.email ? (['email'] as const) : [])] }))
    .filter((x) => x.matchedOn.length > 0)
    .map(({ o, matchedOn }) => ({ customer: customerDTO(o), matchedOn, bookingCount: d.bookings.filter((b) => b.customerId === o.id).length }));
}

function listItem(c: MockCustomer): CustomerListItem {
  const d = mockDb();
  const mine = d.bookings.filter((b) => b.customerId === c.id).map((b) => ({ b, s: summarizeBooking(b), m: bookingMoney(b) }));
  const live = mine.filter(({ s }) => BLOCKING_STATUSES.includes(s.status));
  const out = mine.find(({ s }) => s.status === 'picked_up');
  const next = mine.filter(({ s }) => s.status === 'reserved' && s.startDate >= d.today).sort((a, b) => a.s.startDate.localeCompare(b.s.startDate))[0];
  const visits = [...d.orders.filter((o) => o.customerId === c.id).map((o) => o.createdAt), ...mine.map(({ b }) => b.pickedUpAt ?? '')].filter(Boolean).sort();
  return {
    ...customerDTO(c),
    bookingCount: mine.length,
    nextDate: out ? out.s.endDate : next?.s.startDate,
    hasItemOut: Boolean(out),
    balanceDue: live.reduce((n, { m }) => n + m.balanceDue, 0),
    depositHeld: mine.reduce((n, { m }) => n + m.depositHeld, 0),
    lastVisitAt: visits[visits.length - 1],
    duplicateCount: duplicatesOf(c).length,
  };
}

function profile(c: MockCustomer): CustomerProfile {
  const d = mockDb();
  const orders = d.orders.filter((o) => o.customerId === c.id);
  const bookings = d.bookings.filter((b) => b.customerId === c.id);
  const orderIds = new Set(orders.map((o) => o.id));
  // Net money taken (D-78): sales, rentals and fees in, refunds out; deposits and deposit offsets excluded.
  const totalSpend = d.payments
    .filter((p) => orderIds.has(p.orderId) && p.method !== DEPOSIT_OFFSET_METHOD && p.kind !== 'deposit' && p.kind !== 'deposit_refund')
    .reduce((n, p) => n + (p.direction === 'in' ? p.amount : -p.amount), 0);
  const money = bookings.map(bookingMoney);
  return {
    customer: customerDTO(c),
    createdAt: c.createdAt,
    measurementHistory: [...c.measurementHistory].sort((a, b) => b.measuredOn.localeCompare(a.measuredOn)).map(({ recordedById, ...m }) => ({ ...clone(m), recordedBy: userRef(recordedById) })),
    idProofs: c.idProofs.map(({ url: _url, uploadedById, ...p }) => ({ ...p, uploadedBy: userRef(uploadedById) })),
    orders: orders.map(summarizeOrder).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    bookings: bookings.map(summarizeBooking).sort((a, b) => b.startDate.localeCompare(a.startDate)),
    totalSpend,
    depositHeld: money.reduce((n, m) => n + m.depositHeld, 0),
    balanceDue: bookings.reduce((n, b, i) => n + (BLOCKING_STATUSES.includes(b.status) ? money[i]!.balanceDue : 0), 0),
  };
}

function load(id: string) {
  const c = mockDb().customers.find((x) => x.id === id);
  if (!c) throw notFound('customer');
  return c;
}

function assertPhoneFree(phone: string, exceptId?: string) {
  // One phone number, one customer (D-125): the last 10 digits ignore a country code typed or not.
  const same = mockDb().customers.find((c) => c.id !== exceptId && phoneKey(c.phone) === phoneKey(phone));
  if (same) throw new ApiError('DUPLICATE_PHONE', `${same.name} already has this number.`, 409, { customerId: same.id, name: same.name, field: 'phone' });
}

export const mockCustomers: CustomersService = {
  async list({ q, filter, page, pageSize } = {}) {
    await simulate();
    await currentActor();
    const rows = mockDb()
      .customers.filter((c) => matches(q, c.name, c.phone, c.email))
      .map(listItem)
      .filter(
        (c) =>
          !filter ||
          (filter === 'upcoming' && c.nextDate !== undefined && !c.hasItemOut) ||
          (filter === 'out' && c.hasItemOut) ||
          (filter === 'balance_due' && c.balanceDue > 0) ||
          (filter === 'deposit_held' && c.depositHeld > 0) ||
          (filter === 'no_bookings' && c.bookingCount === 0)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return paginate(rows, page, pageSize);
  },

  async create(input) {
    await simulate();
    await currentActor();
    const data = parseInput(customerCreateSchema, input);
    assertPhoneFree(data.phone);
    const customer: MockCustomer = { id: nextId(4), ...data, createdAt: new Date().toISOString(), measurementHistory: [], idProofs: [] };
    if (data.measurements) customer.measuredOn = mockDb().today;
    mockDb().customers.push(customer);
    return { customer: customerDTO(customer) };
  },

  async get(id) {
    await simulate();
    await currentActor();
    return profile(load(id));
  },

  async update(id, input) {
    await simulate();
    const actor = await currentActor();
    const data = parseInput(customerUpdateSchema, input);
    const c = load(id);
    if (data.phone !== undefined) assertPhoneFree(data.phone, c.id);
    const before = { name: c.name, phone: c.phone, email: c.email };
    if (data.name !== undefined) c.name = data.name;
    if (data.phone !== undefined) c.phone = data.phone;
    if (data.email !== undefined) c.email = data.email || undefined;
    if (data.notes !== undefined) c.notes = data.notes || undefined;
    if (data.measurements) {
      const { measuredOn, ...values } = data.measurements;
      if (measuredOn > mockDb().today) throw new ApiError('VALIDATION_FAILED', 'Measurements can’t be from the future.', 400, { issues: [{ path: ['measurements', 'measuredOn'], message: 'Choose today or an earlier day.' }] });
      // D-152: the current set moves to the history; the newest day is current.
      if (c.measurements && c.measuredOn) c.measurementHistory.push({ measuredOn: c.measuredOn, values: c.measurements, recordedById: actor.id, recordedAt: new Date().toISOString() });
      const entries = [...c.measurementHistory, { measuredOn, values, recordedById: actor.id, recordedAt: new Date().toISOString() }].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
      const latest = entries.pop()!;
      c.measurementHistory = entries;
      c.measurements = latest.values;
      c.measuredOn = latest.measuredOn;
    }
    audit({ actorId: actor.id, action: 'customer.update', entity: 'customer', entityId: c.id, before, after: { name: c.name, phone: c.phone, email: c.email } });
    return profile(c);
  },

  async duplicates(id) {
    await simulate();
    await currentActor();
    return { items: duplicatesOf(load(id)) };
  },

  async uploadIdProof(id, file, kind) {
    await simulate();
    const actor = await currentActor();
    const c = load(id);
    if (!(ID_PROOF_TYPES as readonly string[]).includes(file.type)) throw new ApiError('VALIDATION_FAILED', 'Use a photo (JPG, PNG, WebP) or a PDF.', 400);
    if (file.size > ID_PROOF_MAX_BYTES) throw new ApiError('VALIDATION_FAILED', 'Use a file of 5 MB or less.', 400);
    const proof = { id: nextId(9), kind, fileName: file.name, contentType: file.type, size: file.size, url: URL.createObjectURL(file), uploadedById: actor.id, uploadedAt: new Date().toISOString() };
    c.idProofs.push(proof);
    audit({ actorId: actor.id, action: 'customer.id_proof.add', entity: 'customer', entityId: c.id, after: { kind, fileName: file.name } });
    const { url: _url, uploadedById, ...dto } = proof;
    return { idProof: { ...dto, uploadedBy: userRef(uploadedById) } };
  },

  async idProofUrl(id, proofId) {
    await simulate();
    const actor = await currentActor();
    const proof = load(id).idProofs.find((p) => p.id === proofId);
    if (!proof) throw notFound('document');
    // Viewing private documents is audited too.
    audit({ actorId: actor.id, action: 'customer.id_proof.view', entity: 'customer', entityId: id, after: { fileName: proof.fileName } });
    return { url: proof.url, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
  },

  async removeIdProof(id, proofId) {
    await simulate();
    const actor = await currentActor();
    const c = load(id);
    const proof = c.idProofs.find((p) => p.id === proofId);
    if (!proof) throw notFound('document');
    c.idProofs = c.idProofs.filter((p) => p.id !== proofId);
    audit({ actorId: actor.id, action: 'customer.id_proof.remove', entity: 'customer', entityId: c.id, before: { fileName: proof.fileName } });
  },
};
