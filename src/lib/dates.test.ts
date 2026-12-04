import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addDays, computeBlockWindow, dateToDay, dayToDate, formatInstantStable, rangesOverlap, toStoreDay, toUTCDay } from './dates';

/* E18: "today" is the store-local date, whatever the server clock's zone (B0). */
describe('toStoreDay at the store midnight', () => {
  test('Mumbai (UTC+5:30): 23:30 and 00:30 local fall on different days', () => {
    assert.equal(toStoreDay(new Date('2026-11-17T18:00:00Z'), 'Asia/Kolkata'), '2026-11-17'); // 23:30 IST
    assert.equal(toStoreDay(new Date('2026-11-17T19:00:00Z'), 'Asia/Kolkata'), '2026-11-18'); // 00:30 IST
  });

  test('New York across the DST change uses the local date, not UTC', () => {
    // 2026-11-01 is the end of DST in the US: 23:30 EST is 04:30 UTC the next day.
    assert.equal(toStoreDay(new Date('2026-11-02T04:30:00Z'), 'America/New_York'), '2026-11-01');
    assert.equal(toStoreDay(new Date('2026-03-08T07:30:00Z'), 'America/New_York'), '2026-03-08');
  });

  test('days round-trip through the stored UTC-midnight Date', () => {
    const d = dayToDate('2026-02-28');
    assert.equal(d.toISOString(), '2026-02-28T00:00:00.000Z');
    assert.equal(dateToDay(d), '2026-02-28');
  });
});

/* B0: the blocking window and overlap rule (CLAUDE.md hard rule). */

describe('computeBlockWindow', () => {
  test('a 5-day rental with 2 buffer days blocks 7 days, inclusive', () => {
    assert.deepEqual(computeBlockWindow('2026-01-01', '2026-01-05', 2), { blockedFrom: '2026-01-01', blockedUntil: '2026-01-07' });
  });

  test('Dates in, UTC-midnight Dates out', () => {
    const w = computeBlockWindow(new Date('2026-01-01T15:30:00Z'), new Date('2026-01-05T00:00:00Z'), 2);
    assert.equal(w.blockedFrom.toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(w.blockedUntil.toISOString(), '2026-01-07T00:00:00.000Z');
  });

  test('a 1-day rental with no buffer blocks only that day (E27)', () => {
    assert.deepEqual(computeBlockWindow('2026-03-10', '2026-03-10', 0), { blockedFrom: '2026-03-10', blockedUntil: '2026-03-10' });
  });

  test('month and leap-year edges', () => {
    assert.equal(computeBlockWindow('2028-02-27', '2028-02-28', 2).blockedUntil, '2028-03-01');
    assert.equal(computeBlockWindow('2026-12-30', '2026-12-31', 2).blockedUntil, '2027-01-02');
  });

  test('rejects an end before the start, or a bad buffer', () => {
    assert.throws(() => computeBlockWindow('2026-01-05', '2026-01-04', 2));
    assert.throws(() => computeBlockWindow('2026-01-01', '2026-01-05', -1));
    assert.throws(() => computeBlockWindow('2026-01-01', '2026-01-05', 1.5));
  });
});

describe('rangesOverlap', () => {
  const booked = { blockedFrom: '2026-01-01', blockedUntil: '2026-01-07' }; // ends Jan 5 + 2 buffer days

  test('the buffer edge: blocks a request from Jan 7, not one from Jan 8', () => {
    assert.equal(rangesOverlap(booked, computeBlockWindow('2026-01-07', '2026-01-09', 2)), true);
    assert.equal(rangesOverlap(booked, computeBlockWindow('2026-01-08', '2026-01-09', 2)), false);
  });

  test('the request’s own buffer counts: a rental ending the day before needs its cleaning days too', () => {
    // Request Dec 28–30 + 2 buffer = until Jan 1, which touches the booking's first day.
    assert.equal(rangesOverlap(booked, computeBlockWindow('2025-12-28', '2025-12-30', 2)), true);
    assert.equal(rangesOverlap(booked, computeBlockWindow('2025-12-27', '2025-12-29', 1)), false);
  });

  test('inclusive on both ends, symmetric, works on Dates and mixed forms', () => {
    assert.equal(rangesOverlap(booked, { blockedFrom: '2026-01-07', blockedUntil: '2026-01-07' }), true);
    assert.equal(rangesOverlap({ blockedFrom: '2026-01-07', blockedUntil: '2026-01-07' }, booked), true);
    assert.equal(rangesOverlap({ blockedFrom: toUTCDay('2026-01-08'), blockedUntil: toUTCDay('2026-01-10') }, booked), false);
    assert.equal(rangesOverlap({ blockedFrom: toUTCDay('2025-12-01'), blockedUntil: '2026-01-01' }, booked), true);
  });
});

describe('toUTCDay', () => {
  test('normalises days and instants to UTC midnight', () => {
    assert.equal(toUTCDay('2026-01-05').toISOString(), '2026-01-05T00:00:00.000Z');
    assert.equal(toUTCDay(new Date('2026-01-05T23:59:59Z')).toISOString(), '2026-01-05T00:00:00.000Z');
    assert.equal(addDays(toUTCDay('2026-01-05'), 2).toISOString(), '2026-01-07T00:00:00.000Z');
  });

  test('rejects malformed or impossible days', () => {
    assert.throws(() => toUTCDay('2026-1-5'));
    assert.throws(() => toUTCDay('2026-02-30'));
    assert.throws(() => toUTCDay(new Date('nope')));
  });
});

test('formatInstantStable pins the am/pm marker and the space before it', () => {
  const iso = '2026-12-04T08:39:00.000Z'; // 2:09 pm in Asia/Kolkata
  const out = formatInstantStable(iso, { hour: 'numeric', minute: '2-digit' }, 'en-IN', 'Asia/Kolkata');
  assert.equal(out, '2:09 pm');
});
