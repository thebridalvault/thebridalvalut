import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { atStoreTime, inQuietHours, nextOpen, overdueDueOn, reminderAt } from './schedule';

const IST = 'Asia/Kolkata';
const LONDON = 'Europe/London';
const quiet = { start: '21:00', end: '09:00' };
const ist = (s: string) => new Date(`${s}+05:30`);

describe('store-local times', () => {
  it('10:00 in the store is 04:30 UTC in India', () => {
    assert.equal(atStoreTime('2026-12-12', '10:00', IST).toISOString(), '2026-12-12T04:30:00.000Z');
  });
  it('follows summer time where there is one', () => {
    assert.equal(atStoreTime('2026-07-01', '10:00', LONDON).toISOString(), '2026-07-01T09:00:00.000Z');
    assert.equal(atStoreTime('2026-12-01', '10:00', LONDON).toISOString(), '2026-12-01T10:00:00.000Z');
  });
  it('a reminder one day before pickup at 10:00', () => {
    assert.equal(reminderAt('2026-12-12', 1, '10:00', IST).toISOString(), ist('2026-12-11T10:00:00').toISOString());
  });
});

describe('quiet hours', () => {
  it('wrap midnight', () => {
    assert.equal(inQuietHours(ist('2026-12-11T20:59:00'), quiet, IST), false);
    assert.equal(inQuietHours(ist('2026-12-11T21:00:00'), quiet, IST), true);
    assert.equal(inQuietHours(ist('2026-12-12T03:00:00'), quiet, IST), true);
    assert.equal(inQuietHours(ist('2026-12-12T09:00:00'), quiet, IST), false);
  });
  it('a message made at night waits for the morning', () => {
    assert.equal(nextOpen(ist('2026-12-11T22:15:00'), quiet, IST).toISOString(), ist('2026-12-12T09:00:00').toISOString());
    assert.equal(nextOpen(ist('2026-12-12T06:00:00'), quiet, IST).toISOString(), ist('2026-12-12T09:00:00').toISOString());
    const day = ist('2026-12-12T11:00:00');
    assert.equal(nextOpen(day, quiet, IST), day);
  });
  it('same start and end mean none', () => {
    assert.equal(inQuietHours(ist('2026-12-12T03:00:00'), { start: '00:00', end: '00:00' }, IST), false);
  });
  it('a window inside one day', () => {
    assert.equal(inQuietHours(ist('2026-12-12T13:30:00'), { start: '13:00', end: '14:00' }, IST), true);
    assert.equal(inQuietHours(ist('2026-12-12T14:00:00'), { start: '13:00', end: '14:00' }, IST), false);
  });
});

describe('overdue cadence', () => {
  const c = { dailyFor: 7, thenEvery: 3, max: 10 };
  it('daily for a week, then every three days, ten at most', () => {
    const days: number[] = [];
    let sent = 0;
    for (let d = 0; d <= 40; d += 1) {
      if (overdueDueOn(d, sent, c)) {
        days.push(d);
        sent += 1;
      }
    }
    assert.deepEqual(days, [1, 2, 3, 4, 5, 6, 7, 10, 13, 16]);
  });
  it('a maximum of 0 sends none', () => {
    assert.equal(overdueDueOn(1, 0, { ...c, max: 0 }), false);
  });
});
