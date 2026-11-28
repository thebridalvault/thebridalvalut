'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DateRangePicker, type DateRange, type DayAvailability } from '@/components/ui/DateRangePicker';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { addDays, eachDay, type IsoDay } from '@/lib/day';
import { api, errorMessage } from '@/services';
import { usePosCart, type CartLine } from '@/stores/usePosCart';
import { usePos } from './PosContext';

/** How far ahead the picker shows booked days. */
const HORIZON_DAYS = 240;

/** One rental line, or every rental line in the cart at once (D-211). */
export type DatesTarget = { kind: 'line'; lineId: string } | { kind: 'all' };
type Scope = 'line' | 'all';

export interface RentalDatesModalProps {
  target: DatesTarget | null;
  onClose: () => void;
}

const targetKey = (t: DatesTarget | null) => (t ? (t.kind === 'line' ? t.lineId : 'all') : '');

/**
 * Rental dates (P-01, D-135, D-211) for one cart line or for all rental lines together. Days where
 * fewer than the needed quantity are free show as booked (rented days) or cleaning (buffer days);
 * for all rentals, a day blocked for any of the items is blocked. The picker won't let the window
 * [start, end + buffer] cross them. Other lines of this cart are counted by the live check.
 */
export function RentalDatesModal({ target, onClose }: RentalDatesModalProps) {
  const lines = usePosCart((s) => s.lines);
  const rentals = lines.filter((l) => l.mode === 'rental');
  const line = target?.kind === 'line' ? (lines.find((l) => l.id === target.lineId) ?? null) : null;
  // The scope follows the target it was opened for, until staff switch it (no effect needed).
  const key = targetKey(target);
  const [chosen, setChosen] = useState<{ key: string; scope: Scope } | null>(null);
  const scope: Scope = chosen?.key === key ? chosen.scope : target?.kind === 'all' || !line ? 'all' : 'line';
  const open = target !== null && (scope === 'all' ? rentals.length > 0 : line !== null);
  const title = !open ? 'Rental dates' : scope === 'all' ? `Rental dates · all ${rentals.length} rentals` : `Rental dates · ${line!.product.name}`;

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} size="lg" title={title} description="Pick the pickup day, then the return day. Booked and cleaning days can’t be chosen.">
      {open && <DatesBody key={key} line={line} rentals={rentals} scope={scope} onScope={(s) => setChosen({ key, scope: s })} onClose={onClose} />}
    </Modal>
  );
}

function DatesBody({ line, rentals, scope, onScope, onClose }: { line: CartLine | null; rentals: CartLine[]; scope: Scope; onScope: (s: Scope) => void; onClose: () => void }) {
  const { today, settings, day, money } = usePos();
  const setDates = usePosCart((s) => s.setDates);
  const applyAll = usePosCart((s) => s.applyDatesToAll);
  const to = addDays(today, HORIZON_DAYS);

  // Shared dates when every rental already has the same ones, else this line's.
  const first = rentals[0];
  const shared = first?.startDate && first.endDate && rentals.every((l) => l.startDate === first.startDate && l.endDate === first.endDate);
  const [range, setRange] = useState<DateRange>(() =>
    line && (scope === 'line' || !shared) ? { start: line.startDate, end: line.endDate } : shared ? { start: first!.startDate, end: first!.endDate } : { start: null, end: null }
  );

  // The products whose booked days matter, with the units needed of each (two lines of one product add up).
  const needs = new Map<string, { line: CartLine; qty: number }>();
  for (const l of scope === 'all' ? rentals : [line!]) {
    const n = needs.get(l.product.id);
    needs.set(l.product.id, { line: n?.line ?? l, qty: (n?.qty ?? 0) + l.qty });
  }
  const items = [...needs.values()];
  const ids = items.map((x) => x.line.product.id);
  const buffer = Math.max(...items.map((x) => x.line.product.bufferDays ?? settings.rental.defaultBufferDays));

  const avail = useQuery(`pos:dates-availability:${ids.join(',')}:${today}`, () => Promise.all(ids.map((id) => api.products.availability(id, { from: today, to }))));

  const unavailable: Partial<Record<IsoDay, DayAvailability>> = {};
  if (avail.data) {
    for (const d of eachDay(today, to)) {
      for (const [i, a] of avail.data.entries()) {
        if ((a.freeByDay[d] ?? 0) >= items[i]!.qty) continue;
        // Rented if any window covering the day is in its rented part; otherwise it's cleaning. Booked wins.
        const rented = a.windows.some((w) => w.blockedFrom <= d && w.endDate >= d);
        if (rented) {
          unavailable[d] = 'booked';
          break;
        }
        unavailable[d] = 'cleaning';
      }
    }
  }

  function save() {
    if (!range.start || !range.end) return;
    if (scope === 'all') applyAll(range.start, range.end);
    else setDates(line!.id, range.start, range.end);
    onClose();
  }

  const freeAgain = range.end ? `, so ${scope === 'all' ? 'everything is' : 'it’s'} free again on ${day(addDays(range.end, buffer + 1), { weekday: 'short', day: 'numeric', month: 'short' })}` : '';
  const p = line?.product;

  return (
    <div className="flex flex-col gap-4">
      {line && rentals.length > 1 && (
        <SegmentedControl
          label="Dates for"
          value={scope}
          onValueChange={onScope}
          options={[
            { value: 'line', label: 'This item' },
            { value: 'all', label: `All ${rentals.length} rentals` },
          ]}
          className="self-start"
        />
      )}
      {Boolean(avail.error) && !avail.data && (
        <Alert tone="warning" title="Booked days didn’t load" action={<Button size="sm" variant="outline" onClick={avail.reload}>Try again</Button>}>
          {errorMessage(avail.error)} You can still pick dates: the cart checks them, and checkout checks them again.
        </Alert>
      )}
      {avail.pending && !avail.data ? (
        <div className="grid gap-6 md:grid-cols-2" aria-busy="true" aria-label="Loading booked days">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : (
        <DateRangePicker label="Rental dates" value={range} onChange={setRange} today={today} unavailable={unavailable} bufferDays={buffer} maxDate={to} locale={settings.locale} months={2} />
      )}
      {scope === 'all' ? (
        <p className="text-sm text-fg-secondary">
          For {rentals.map((l) => l.product.name).join(', ')}. A day booked or being cleaned for any of them can’t be chosen. The longest cleaning time is {buffer} {buffer === 1 ? 'day' : 'days'}
          {freeAgain}.
        </p>
      ) : (
        p && (
          <p className="text-sm text-fg-secondary">
            {p.tracking === 'quantity' ? `${line!.qty} of ${p.usableQty} units needed. ` : ''}
            {p.rentalPriceUnit === 'per_day' ? `${money(p.rentalPrice ?? 0)} per day.` : `${money(p.rentalPrice ?? 0)} for the rental.`} Each rental is followed by {buffer} cleaning {buffer === 1 ? 'day' : 'days'}
            {freeAgain}.
          </p>
        )
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="dark" onClick={save} disabled={!range.start || !range.end} disabledReason="Choose the pickup and return days first">
          {scope === 'all' ? `Use these dates for all ${rentals.length}` : 'Use these dates'}
        </Button>
      </div>
    </div>
  );
}
