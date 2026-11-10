/*
 * Checks the availability timeline (src/lib/availability-timeline.ts) against the hard rule
 * in CLAUDE.md, product by product and day by day over the mock seed:
 *   a window blocks [startDate, endDate + bufferDays]; it covers day d when
 *   blockedFrom <= d && blockedUntil >= d; only reserved, picked_up and returned block.
 * Brute force on one side, the timeline's own maths on the other. Exits 1 on any mismatch.
 * Run: npm run check:availability
 */
import { BLOCKING_STATUSES } from '../src/lib/booking-status';
import { dayStates, monthSegments, packLanes, splitWindow, type TimelineWindow } from '../src/lib/availability-timeline';
import { addDays, addMonths, daysInMonth, eachDay } from '../src/lib/day';
import { effectiveWindow, freeByDay } from '../src/services/mock/availability';
import { buildSeed } from '../src/services/mock/fixtures';

const problems: string[] = [];
const fail = (msg: string) => problems.push(msg);

// The brief's example: a 5-day rental with a 2-day buffer blocks 7 days, 5 rented + 2 cleaning.
{
  const start = '2026-11-10';
  const end = addDays(start, 4);
  const w = { blockedFrom: start, blockedUntil: addDays(end, 2), bufferDays: 2 };
  const { rented, cleaning } = splitWindow(w);
  if (eachDay(w.blockedFrom, w.blockedUntil).length !== 7) fail('5-day rental should block 7 days');
  if (rented?.until !== end || cleaning?.from !== addDays(end, 1) || cleaning?.until !== addDays(end, 2)) fail(`5-day rental split wrong: ${JSON.stringify({ rented, cleaning })}`);
}
// A 1-day rental (E27) and a zero buffer.
{
  const one = splitWindow({ blockedFrom: '2026-11-10', blockedUntil: '2026-11-12', bufferDays: 2 });
  if (one.rented?.from !== '2026-11-10' || one.rented.until !== '2026-11-10') fail('1-day rental should rent exactly one day');
  const none = splitWindow({ blockedFrom: '2026-11-10', blockedUntil: '2026-11-14', bufferDays: 0 });
  if (none.cleaning !== null || none.rented?.until !== '2026-11-14') fail('zero buffer should have no cleaning days');
}

const db = buildSeed(new Date(), { bulk: true });
const { today } = db;
const from = addMonths(today, 0);
const last = addMonths(today, 6);
const to = addDays(last, daysInMonth(last) - 1);
const days = eachDay(from, to);
let checkedDays = 0;
const collisions = new Set<string>();
let checkedWindows = 0;

for (const p of db.products) {
  // What GET /api/products/[id]/availability returns: blocking windows overlapping the range.
  const windows: (TimelineWindow & { endDate: string })[] = [];
  for (const b of db.bookings) {
    if (!BLOCKING_STATUSES.includes(b.status)) continue;
    for (const l of b.lines) {
      if (l.productId !== p.id) continue;
      const w = effectiveWindow(l, b.status, today);
      if (w.blockedFrom <= to && w.blockedUntil >= from) windows.push({ bookingId: b.id, qty: l.qty, bufferDays: l.bufferDays, endDate: l.endDate, ...w });
      // A stored window is exactly [start, end + buffer], or [start, return + buffer] once returned.
      if (b.status !== 'returned' && l.blockedUntil !== addDays(l.endDate, l.bufferDays)) fail(`${p.name}: ${b.id} blockedUntil ${l.blockedUntil} ≠ end + buffer`);
      if (l.blockedFrom !== l.startDate) fail(`${p.name}: ${b.id} blockedFrom ≠ startDate`);
    }
  }
  checkedWindows += windows.length;

  const states = dayStates(days, windows, p.usableQty);
  const free = freeByDay(p.id, p.usableQty, db.bookings, from, to, today);
  for (const d of days) {
    checkedDays += 1;
    // Brute force straight from the rule, over every booking (not just the returned windows).
    let used = 0;
    let stored = 0;
    let rented = false;
    for (const b of db.bookings) {
      if (!BLOCKING_STATUSES.includes(b.status)) continue;
      for (const l of b.lines) {
        if (l.productId !== p.id) continue;
        if (l.blockedFrom <= d && l.blockedUntil >= d) stored += l.qty;
        const w = effectiveWindow(l, b.status, today);
        if (w.blockedFrom <= d && w.blockedUntil >= d) {
          used += l.qty;
          if (d <= addDays(w.blockedUntil, -l.bufferDays)) rented = true;
        }
      }
    }
    // Double-booking is judged on the stored windows. An overdue item still out (D-89) can
    // push past stock: that's a late-return collision (E3), raised as an alert, never a booking.
    if (stored > p.stockQty) fail(`${p.name} ${d}: ${stored} units booked > stock ${p.stockQty} (double-booked)`);
    else if (used > p.stockQty) collisions.add(`${p.name} on ${d}`);
    const expectedFree = Math.max(0, p.usableQty - used);
    const expected = p.usableQty <= 0 ? 'unavailable' : expectedFree === p.usableQty ? 'free' : expectedFree > 0 ? 'partial' : rented ? 'booked' : 'cleaning';
    const got = states[d]!;
    if (got.state !== expected || got.free !== (p.usableQty <= 0 ? 0 : expectedFree)) fail(`${p.name} ${d}: timeline says ${got.state}/${got.free}, rule says ${expected}/${expectedFree}`);
    if (free[d] !== expectedFree) fail(`${p.name} ${d}: freeByDay ${free[d]} ≠ ${expectedFree}`);
  }

  // Lanes never overlap, and month segments cover each blocked day exactly once per window.
  for (const lane of packLanes(windows)) {
    for (let i = 1; i < lane.length; i++) if (lane[i - 1]!.blockedUntil >= lane[i]!.blockedFrom) fail(`${p.name}: overlapping windows share a lane`);
  }
  for (const w of windows) {
    let covered = 0;
    for (let m = 0; m < 7; m++) {
      const ms = addMonths(from, m);
      const me = addDays(ms, daysInMonth(ms) - 1);
      for (const s of monthSegments([w], ms, me)) {
        covered += s.endCol - s.startCol + 1;
        if (s.rentedDays + s.cleaningDays !== s.endCol - s.startCol + 1) fail(`${p.name}: segment days don’t add up (${w.bookingId}, ${ms})`);
      }
    }
    const inRange = eachDay(w.blockedFrom < from ? from : w.blockedFrom, w.blockedUntil > to ? to : w.blockedUntil).length;
    if (covered !== inRange) fail(`${p.name}: window ${w.bookingId} drawn over ${covered} days, blocks ${inRange} in range`);
  }
}

if (problems.length) {
  console.error(`✗ ${problems.length} problems:\n${problems.slice(0, 40).join('\n')}`);
  process.exit(1);
}
if (collisions.size) console.log(`ℹ Late-return collisions (E3, shown as alerts, expected in the seed): ${[...collisions].join(', ')}`);
console.log(`✓ Availability timeline matches the blocked-window rule: ${db.products.length} products, ${checkedWindows} windows, ${checkedDays} product-days (${from} to ${to}).`);
