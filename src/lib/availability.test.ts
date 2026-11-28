import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BookingStatus } from '@/lib/booking-status';
import { addDays } from '@/lib/day';
import { checkCart, effectiveWindow, findDoubleBookings, freeByDay, overlaps, type CartCheckProduct, type WindowBooking } from './availability';

/*
 * The hard rule (CLAUDE.md): a rental blocks [startDate, endDate + bufferDays]; two windows
 * overlap when existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom;
 * only reserved, picked_up and returned block. These pure functions are the reference the real
 * checkout transaction must match (docs/handoff/backend-integration.md §4).
 */

const TODAY = '2026-11-14';
const P = 'p1';

function booking(id: string, status: BookingStatus, start: string, end: string, { qty = 1, buffer = 2, productId = P } = {}): WindowBooking {
  return { id, status, lines: [{ productId, qty, blockedFrom: start, blockedUntil: addDays(end, buffer), endDate: end, bufferDays: buffer }] };
}
const product = (over: Partial<CartCheckProduct> = {}): Map<string, CartCheckProduct> =>
  new Map([[P, { id: P, status: 'active', rentable: true, sellable: true, usableQty: 1, bufferDays: 2, ...over }]]);

describe('overlaps', () => {
  const w = (a: string, b: string) => ({ blockedFrom: a, blockedUntil: b });
  it('touching on one shared day overlaps (inclusive ends)', () => {
    assert.equal(overlaps(w('2026-11-10', '2026-11-16'), w('2026-11-16', '2026-11-20')), true);
    assert.equal(overlaps(w('2026-11-16', '2026-11-20'), w('2026-11-10', '2026-11-16')), true);
  });
  it('the day after the window ends is free', () => {
    assert.equal(overlaps(w('2026-11-10', '2026-11-16'), w('2026-11-17', '2026-11-20')), false);
    assert.equal(overlaps(w('2026-11-17', '2026-11-20'), w('2026-11-10', '2026-11-16')), false);
  });
  it('containment either way overlaps', () => {
    assert.equal(overlaps(w('2026-11-01', '2026-11-30'), w('2026-11-10', '2026-11-11')), true);
    assert.equal(overlaps(w('2026-11-10', '2026-11-11'), w('2026-11-01', '2026-11-30')), true);
  });
  it('one-day windows', () => {
    assert.equal(overlaps(w('2026-11-14', '2026-11-14'), w('2026-11-14', '2026-11-14')), true);
    assert.equal(overlaps(w('2026-11-14', '2026-11-14'), w('2026-11-15', '2026-11-15')), false);
  });
});

describe('effectiveWindow (D-89)', () => {
  const line = { productId: P, qty: 1, blockedFrom: '2026-11-05', blockedUntil: '2026-11-12', endDate: '2026-11-10', bufferDays: 2 };
  it('an overdue picked-up item blocks until today + buffer', () => {
    assert.deepEqual(effectiveWindow(line, 'picked_up', TODAY), { blockedFrom: '2026-11-05', blockedUntil: '2026-11-16' });
  });
  it('on time, reserved or returned: the stored window', () => {
    assert.deepEqual(effectiveWindow(line, 'picked_up', '2026-11-10'), { blockedFrom: '2026-11-05', blockedUntil: '2026-11-12' });
    assert.deepEqual(effectiveWindow(line, 'reserved', TODAY), { blockedFrom: '2026-11-05', blockedUntil: '2026-11-12' });
    assert.deepEqual(effectiveWindow(line, 'returned', TODAY), { blockedFrom: '2026-11-05', blockedUntil: '2026-11-12' });
  });
});

describe('freeByDay', () => {
  it('counts only blocking statuses, buffer days included', () => {
    const bookings = [booking('a', 'reserved', '2026-11-20', '2026-11-22'), booking('b', 'cancelled', '2026-11-25', '2026-11-26'), booking('c', 'completed', '2026-11-25', '2026-11-26')];
    const free = freeByDay(P, 1, bookings, '2026-11-19', '2026-11-26', TODAY);
    assert.deepEqual(free, { '2026-11-19': 1, '2026-11-20': 0, '2026-11-21': 0, '2026-11-22': 0, '2026-11-23': 0, '2026-11-24': 0, '2026-11-25': 1, '2026-11-26': 1 });
  });
  it('never goes below zero', () => {
    const bookings = [booking('a', 'reserved', '2026-11-20', '2026-11-20', { qty: 2 })];
    assert.equal(freeByDay(P, 1, bookings, '2026-11-20', '2026-11-20', TODAY)['2026-11-20'], 0);
  });
});

describe('checkCart', () => {
  const rental = (start: string, end: string, qty = 1) => ({ type: 'rental' as const, productId: P, qty, startDate: start, endDate: end });

  it('refuses a rental that overlaps an existing window, with the conflict and next free start', () => {
    const res = checkCart([rental('2026-11-21', '2026-11-23')], product(), [booking('a', 'reserved', '2026-11-20', '2026-11-22')], TODAY);
    assert.equal(res.ok, false);
    const line = res.lines[0]!;
    assert.equal(line.status, 'unavailable');
    assert.equal(line.availableQty, 0);
    assert.equal(line.conflicts[0]?.kind, 'booking');
    // Existing blocks to the 24th; a 3-day rental + 2 buffer needs 5 free days from its start.
    assert.equal(line.nextAvailableStart, '2026-11-25');
  });
  it('the buffer of the new line counts: ending the day before an existing start is still a conflict', () => {
    const res = checkCart([rental('2026-11-16', '2026-11-19')], product(), [booking('a', 'reserved', '2026-11-20', '2026-11-22')], TODAY);
    assert.equal(res.lines[0]!.status, 'unavailable');
  });
  it('starting the day after an existing window ends (buffer included) is free', () => {
    const res = checkCart([rental('2026-11-25', '2026-11-27')], product(), [booking('a', 'reserved', '2026-11-20', '2026-11-22')], TODAY);
    assert.equal(res.ok, true);
  });
  it('cancelled and completed bookings never block', () => {
    const res = checkCart([rental('2026-11-20', '2026-11-22')], product(), [booking('a', 'cancelled', '2026-11-20', '2026-11-22'), booking('b', 'completed', '2026-11-20', '2026-11-22')], TODAY);
    assert.equal(res.ok, true);
  });
  it('an earlier line of the same cart holds its unit (no double-booking inside one cart)', () => {
    const res = checkCart([rental('2026-11-20', '2026-11-21'), rental('2026-11-21', '2026-11-22')], product(), [], TODAY);
    assert.equal(res.lines[0]!.status, 'available');
    assert.equal(res.lines[1]!.status, 'unavailable');
    assert.equal(res.lines[1]!.conflicts[0]?.kind, 'cart');
  });
  it('with 2 units, the second overlapping rental is the last one', () => {
    const res = checkCart([rental('2026-11-20', '2026-11-21')], product({ usableQty: 2 }), [booking('a', 'reserved', '2026-11-20', '2026-11-22')], TODAY);
    assert.equal(res.lines[0]!.status, 'last_one');
    assert.equal(res.ok, true);
  });
  it('a sale must leave future bookings their units', () => {
    const res = checkCart([{ type: 'sale', productId: P, qty: 1 }], product(), [booking('a', 'reserved', '2026-12-20', '2026-12-22')], TODAY);
    assert.equal(res.lines[0]!.status, 'unavailable');
  });
  it('an overdue item still blocks today + buffer', () => {
    const res = checkCart([rental(addDays(TODAY, 1), addDays(TODAY, 2))], product(), [booking('a', 'picked_up', '2026-11-05', '2026-11-10')], TODAY);
    assert.equal(res.lines[0]!.status, 'unavailable');
  });
  it('excludeBookingId ignores the booking being extended', () => {
    const res = checkCart([rental('2026-11-20', '2026-11-24')], product(), [booking('a', 'reserved', '2026-11-20', '2026-11-22')], TODAY, { excludeBookingId: 'a' });
    assert.equal(res.ok, true);
  });
  it('mode and status mismatches are product_unavailable', () => {
    assert.equal(checkCart([rental('2026-11-20', '2026-11-21')], product({ rentable: false }), [], TODAY).lines[0]!.reason, 'not_rentable');
    assert.equal(checkCart([{ type: 'sale', productId: P, qty: 1 }], product({ sellable: false }), [], TODAY).lines[0]!.reason, 'not_sellable');
    assert.equal(checkCart([rental('2026-11-20', '2026-11-21')], product({ status: 'out_of_service' }), [], TODAY).lines[0]!.status, 'product_unavailable');
    assert.equal(checkCart([rental('2026-11-20', '2026-11-21')], new Map(), [], TODAY).lines[0]!.reason, 'not_found');
  });
});

describe('findDoubleBookings', () => {
  it('flags overlapping windows beyond stock and passes adjacent ones', () => {
    const p = [{ id: P, stockQty: 1 }];
    assert.deepEqual(findDoubleBookings(p, [booking('a', 'reserved', '2026-11-20', '2026-11-22'), booking('b', 'reserved', '2026-11-25', '2026-11-26')]), []);
    assert.equal(findDoubleBookings(p, [booking('a', 'reserved', '2026-11-20', '2026-11-22'), booking('b', 'reserved', '2026-11-24', '2026-11-26')]).length, 2);
  });
});
