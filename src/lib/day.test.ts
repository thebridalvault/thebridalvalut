import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays, addMonths, daysInMonth, diffDays, eachDay, formatDay, formatDayLabel, parseDay, startOfMonth, toStoreDay, weekdayMon } from './day';

/* Whole-UTC-day helpers (CLAUDE.md: dates are whole UTC days, "today" from the store timezone). */

describe('parseDay / formatDay', () => {
  it('round-trips and is UTC midnight', () => {
    assert.equal(formatDay(parseDay('2026-11-14')), '2026-11-14');
    assert.equal(new Date(parseDay('2026-11-14')).toISOString(), '2026-11-14T00:00:00.000Z');
  });
});

describe('addDays / diffDays', () => {
  it('crosses month and year ends', () => {
    assert.equal(addDays('2026-11-30', 1), '2026-12-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  });
  it('is unaffected by daylight saving (whole UTC days)', () => {
    // Europe and the US change clocks on these dates; UTC days stay 24 h.
    assert.equal(addDays('2026-03-28', 2), '2026-03-30');
    assert.equal(addDays('2026-10-31', 2), '2026-11-02');
    assert.equal(diffDays('2026-03-01', '2026-04-01'), 31);
  });
  it('counts whole days, negative backwards', () => {
    assert.equal(diffDays('2026-11-10', '2026-11-14'), 4);
    assert.equal(diffDays('2026-11-14', '2026-11-10'), -4);
    assert.equal(diffDays('2026-11-14', '2026-11-14'), 0);
  });
});

describe('eachDay', () => {
  it('is inclusive at both ends', () => {
    assert.deepEqual(eachDay('2026-11-28', '2026-12-02'), ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });
  it('gives one day for a one-day range and none for a reversed one', () => {
    assert.deepEqual(eachDay('2026-11-14', '2026-11-14'), ['2026-11-14']);
    assert.deepEqual(eachDay('2026-11-15', '2026-11-14'), []);
  });
  it('a 5-day rental with a 2-day buffer blocks 7 days (the brief)', () => {
    const start = '2026-11-10';
    const end = addDays(start, 4);
    assert.equal(eachDay(start, addDays(end, 2)).length, 7);
  });
});

describe('months', () => {
  it('startOfMonth and addMonths work from the 1st (no 31st overflow)', () => {
    assert.equal(startOfMonth('2026-01-31'), '2026-01-01');
    assert.equal(addMonths('2026-01-31', 1), '2026-02-01');
    assert.equal(addMonths('2026-12-15', 1), '2027-01-01');
    assert.equal(addMonths('2026-01-15', -1), '2025-12-01');
  });
  it('daysInMonth knows leap years', () => {
    assert.equal(daysInMonth('2026-02-10'), 28);
    assert.equal(daysInMonth('2028-02-10'), 29);
    assert.equal(daysInMonth('2100-02-01'), 28);
    assert.equal(daysInMonth('2026-11-14'), 30);
  });
  it('weekdayMon is Monday-first', () => {
    assert.equal(weekdayMon('2026-11-16'), 0); // Monday
    assert.equal(weekdayMon('2026-11-14'), 5); // Saturday
    assert.equal(weekdayMon('2026-11-15'), 6); // Sunday
  });
});

describe('toStoreDay', () => {
  it('is the calendar day in the store timezone, not UTC or the browser', () => {
    const at = new Date('2026-11-14T20:00:00Z');
    assert.equal(toStoreDay(at, 'Asia/Kolkata'), '2026-11-15'); // 01:30 next day
    assert.equal(toStoreDay(at, 'UTC'), '2026-11-14');
    assert.equal(toStoreDay(at, 'America/Los_Angeles'), '2026-11-14'); // 12:00
  });
  it('rolls over exactly at store midnight', () => {
    // Asia/Kolkata is UTC+05:30: midnight there is 18:30 UTC the day before.
    assert.equal(toStoreDay(new Date('2026-11-14T18:29:59Z'), 'Asia/Kolkata'), '2026-11-14');
    assert.equal(toStoreDay(new Date('2026-11-14T18:30:00Z'), 'Asia/Kolkata'), '2026-11-15');
  });
});

describe('formatDayLabel', () => {
  it('labels the stored day whatever the runtime timezone', () => {
    assert.equal(formatDayLabel('2026-11-14', { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB'), '14 Nov 2026');
    assert.equal(formatDayLabel('2026-01-01', { weekday: 'long' }, 'en-GB'), 'Thursday');
  });
});
