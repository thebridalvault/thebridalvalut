import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bucketStart, byClosing, changeBp, closerStats, comparePeriod, groupRows, overlapDays, periodDays, resolveRange, utilisationBp } from './reports';

describe('resolveRange', () => {
  const today = '2026-11-11';
  it('presets resolve against the store’s today', () => {
    assert.deepEqual(resolveRange({ preset: '7d' }, today), { from: '2026-11-05', to: today });
    assert.deepEqual(resolveRange({ preset: '30d' }, today), { from: '2026-10-13', to: today });
    assert.deepEqual(resolveRange({ preset: 'this_month' }, today), { from: '2026-11-01', to: today });
    assert.deepEqual(resolveRange({ preset: 'last_month' }, today), { from: '2026-10-01', to: '2026-10-31' });
    assert.deepEqual(resolveRange({ preset: 'last_month' }, '2026-03-05'), { from: '2026-02-01', to: '2026-02-28' });
    assert.deepEqual(resolveRange({ preset: 'this_year' }, today), { from: '2026-01-01', to: today });
    assert.deepEqual(resolveRange({ preset: '12m' }, today), { from: '2025-11-12', to: today });
    assert.deepEqual(resolveRange({ days: 1 }, today), { from: today, to: today });
  });
  it('rejects malformed ranges', () => {
    assert.equal(resolveRange({ from: '2026-11-10', to: '2026-11-01' }, today), null);
    assert.equal(resolveRange({ days: 0 }, today), null);
    assert.equal(resolveRange({ from: '2020-01-01', to: '2026-01-01' }, today), null);
  });
});

describe('comparePeriod', () => {
  it('previous: the same number of days just before', () => {
    assert.deepEqual(comparePeriod({ from: '2026-11-01', to: '2026-11-10' }, 'previous'), { from: '2026-10-22', to: '2026-10-31' });
  });
  it('last year: the same dates, 29 Feb clamped', () => {
    assert.deepEqual(comparePeriod({ from: '2028-02-01', to: '2028-02-29' }, 'last_year'), { from: '2027-02-01', to: '2027-02-28' });
  });
  it('none', () => assert.equal(comparePeriod({ from: '2026-11-01', to: '2026-11-10' }, 'none'), null));
});

describe('grouping', () => {
  it('weeks start on Monday, months on the 1st', () => {
    assert.equal(bucketStart('2026-11-11', 'week'), '2026-11-09');
    assert.equal(bucketStart('2026-11-11', 'month'), '2026-11-01');
    assert.equal(bucketStart('2026-11-11', 'day'), '2026-11-11');
  });
  it('sums each bucket and keeps the period’s edges', () => {
    const rows = ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'].map((day) => ({ day, n: 1 }));
    const months = groupRows(rows, 'month', (a, b) => void (a.n += b.n));
    assert.deepEqual(months, [{ day: '2026-10-30', until: '2026-10-31', n: 2 }, { day: '2026-11-01', until: '2026-11-02', n: 2 }]);
    const weeks = groupRows(rows.map((r) => ({ ...r })), 'week', (a, b) => void (a.n += b.n));
    assert.deepEqual(weeks.map((w) => [w.day, w.until, w.n]), [['2026-10-30', '2026-11-01', 3], ['2026-11-02', '2026-11-02', 1]]);
  });
});

describe('arithmetic', () => {
  it('changeBp', () => {
    assert.equal(changeBp(1125, 1000), 1250);
    assert.equal(changeBp(500, 1000), -5000);
    assert.equal(changeBp(0, 0), 0);
    assert.equal(changeBp(10, 0), null);
    assert.equal(changeBp(10, null), null);
  });
  it('utilisation is capped at 100%', () => {
    assert.equal(utilisationBp(15, 30), 5000);
    assert.equal(utilisationBp(40, 30), 10_000);
    assert.equal(utilisationBp(1, 0), 0);
  });
  it('overlapDays and periodDays', () => {
    const p = { from: '2026-11-01', to: '2026-11-30' };
    assert.equal(periodDays(p), 30);
    assert.equal(overlapDays('2026-10-28', '2026-11-03', p), 3);
    assert.equal(overlapDays('2026-12-01', '2026-12-03', p), 0);
    assert.equal(overlapDays('2026-11-10', '2026-11-12', p), 3);
  });
});

describe('closerStats', () => {
  const orders = [
    { salesStaffId: 'priya', kind: 'sale' as const, value: 10_000 },
    { salesStaffId: 'priya', kind: 'rental' as const, value: 5_001 },
    { salesStaffId: 'farhan', kind: 'rental' as const, value: 15_001 },
    { kind: 'sale' as const, value: 7_000 },
    { salesStaffId: 'divya', kind: 'sale' as const, value: 0 },
  ];
  const r = closerStats(orders);
  it('counts unassigned orders on their own, never credited to anyone', () => {
    assert.equal(r.unassignedOrders, 1);
    assert.equal(r.unassignedValue, 7_000);
    assert.equal(r.assignedOrders, 4);
    assert.equal(r.assignedValue, 30_002);
    assert.equal(r.byStaff.size, 3);
  });
  it('splits sales and rentals, rounds the average and the share', () => {
    const priya = r.byStaff.get('priya')!;
    assert.deepEqual([priya.closedOrders, priya.closedSales, priya.closedRentals, priya.closedValue], [2, 1, 1, 15_001]);
    assert.equal(priya.avgClosedValue, 7_501); // 7500.5 rounds up
    assert.equal(priya.closedShareBp, 5_000);
    assert.equal(r.byStaff.get('farhan')!.avgClosedValue, 15_001);
  });
  it('keeps a closer with nothing but zero-value orders (e.g. former staff)', () => {
    assert.deepEqual(r.byStaff.get('divya'), { closedOrders: 1, closedSales: 1, closedRentals: 0, closedValue: 0, avgClosedValue: 0, closedShareBp: 0 });
  });
  it('no assigned value means no shares', () => {
    const none = closerStats([{ salesStaffId: 'a', kind: 'sale', value: 0 }, { kind: 'sale', value: 500 }]);
    assert.equal(none.byStaff.get('a')!.closedShareBp, 0);
    assert.equal(none.assignedValue, 0);
  });
  it('ranks by value closed, then orders closed', () => {
    const rows = [
      { id: 'a', closedValue: 100, closedOrders: 1 },
      { id: 'b', closedValue: 300, closedOrders: 1 },
      { id: 'c', closedValue: 100, closedOrders: 4 },
    ];
    assert.deepEqual([...rows].sort(byClosing).map((x) => x.id), ['b', 'c', 'a']);
  });
});

describe('CSV', async () => {
  const { csvCell, staffCsv, toCsv } = await import('./report-csv');
  it('quotes, escapes and guards formulas, but keeps numbers and phones', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
    assert.equal(csvCell('@cmd'), "'@cmd");
    assert.equal(csvCell('-19.99'), '-19.99');
    assert.equal(csvCell('+91 98200 41234'), '+91 98200 41234');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvCell(12), '12');
  });
  it('starts with a BOM and ends lines with CRLF', () => {
    assert.equal(toCsv(['A', 'B'], [[1, 'x']]), '﻿A,B\r\n1,x\r\n');
  });
  it('staff export leads with sales closed and ends with the not-assigned row', () => {
    const row = { userId: 'u1', name: 'Priya Sharma', role: 'staff' as const, status: 'active' as const, saleOrders: 2, rentalOrders: 1, ordersHandled: 3, pickups: 1, returns: 0, takenIn: 150_000, closedOrders: 2, closedSales: 1, closedRentals: 1, closedValue: 120_050, avgClosedValue: 60_025, closedShareBp: 7_525 };
    const totals = { ordersHandled: 3, pickups: 1, returns: 0, takenIn: 150_000, closedOrders: 2, closedValue: 120_050, unassignedOrders: 1, unassignedValue: 40_000 };
    const lines = staffCsv({ from: '2026-11-01', to: '2026-11-11', rows: [row], totals }, { currency: 'INR', minorDigits: 2 }).replace('\uFEFF', '').trimEnd().split('\r\n');
    assert.equal(lines.length, 3);
    assert.match(lines[0]!, /^Name,Role,Status,Orders closed,Sales closed,Rentals closed,Value closed \(INR\),Average order \(INR\),Share of team \(%\)/);
    assert.equal(lines[1], 'Priya Sharma,staff,active,2,1,1,1200.50,600.25,75.3,,2,1,3,,1,0,1500.00');
    assert.equal(lines[2], 'Not assigned,,,1,,,400.00,,,,,,,,,,');
  });
});
