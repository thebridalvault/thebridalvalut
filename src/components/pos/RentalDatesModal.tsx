'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { DateRangePicker, type DateRange, type DayAvailability } from '@/components/ui/DateRangePicker';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { addDays, eachDay, type IsoDay } from '@/lib/day';
import { api, errorMessage } from '@/services';
import { usePosCart } from '@/stores/usePosCart';
import { usePos } from './PosContext';

/** How far ahead the picker shows booked days. */
const HORIZON_DAYS = 240;

export interface RentalDatesModalProps {
  lineId: string | null;
  onClose: () => void;
}

/**
 * Rental dates for one cart line (P-01, D-135). Days where fewer than the line's quantity are
 * free show as booked (rented days) or cleaning (buffer days); the picker won't let the window
 * [start, end + buffer] cross them. Other lines of this cart are counted by the live check.
 */
export function RentalDatesModal({ lineId, onClose }: RentalDatesModalProps) {
  const line = usePosCart((s) => s.lines.find((l) => l.id === lineId) ?? null);
  return (
    <Modal open={line !== null} onOpenChange={(o) => !o && onClose()} size="lg" title={line ? `Rental dates · ${line.product.name}` : 'Rental dates'} description="Pick the pickup day, then the return day. Booked and cleaning days can’t be chosen.">
      {line && <DatesBody key={line.id} lineId={line.id} onClose={onClose} />}
    </Modal>
  );
}

function DatesBody({ lineId, onClose }: { lineId: string; onClose: () => void }) {
  const { today, settings, day, money } = usePos();
  const line = usePosCart((s) => s.lines.find((l) => l.id === lineId))!;
  const rentalCount = usePosCart((s) => s.lines.filter((l) => l.mode === 'rental').length);
  const setDates = usePosCart((s) => s.setDates);
  const applyAll = usePosCart((s) => s.applyDatesToAll);
  const [range, setRange] = useState<DateRange>({ start: line.startDate, end: line.endDate });
  const [forAll, setForAll] = useState(false);
  const p = line.product;
  const buffer = p.bufferDays ?? settings.rental.defaultBufferDays;
  const to = addDays(today, HORIZON_DAYS);

  const avail = useQuery(`pos:product-availability:${p.id}:${today}`, () => api.products.availability(p.id, { from: today, to }));

  const unavailable: Partial<Record<IsoDay, DayAvailability>> = {};
  if (avail.data) {
    for (const d of eachDay(today, to)) {
      if ((avail.data.freeByDay[d] ?? 0) >= line.qty) continue;
      // Rented if any window covering the day is in its rented part; otherwise it's cleaning.
      const rented = avail.data.windows.some((w) => w.blockedFrom <= d && w.endDate >= d);
      unavailable[d] = rented ? 'booked' : 'cleaning';
    }
  }

  function save() {
    if (!range.start || !range.end) return;
    if (forAll) applyAll(range.start, range.end);
    else setDates(line.id, range.start, range.end);
    onClose();
  }

  return (
    <div className="flex flex-col gap-4">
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
      <p className="text-sm text-fg-secondary">
        {p.tracking === 'quantity' ? `${line.qty} of ${p.usableQty} units needed. ` : ''}
        {p.rentalPriceUnit === 'per_day' ? `${money(p.rentalPrice ?? 0)} per day.` : `${money(p.rentalPrice ?? 0)} for the rental.`} Each rental is followed by {buffer} cleaning {buffer === 1 ? 'day' : 'days'}
        {range.end ? `, so it’s free again on ${day(addDays(range.end, buffer + 1), { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {rentalCount > 1 ? (
          <Checkbox label={`Apply these dates to all ${rentalCount} rental lines`} checked={forAll} onChange={(e) => setForAll(e.target.checked)} />
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="dark" onClick={save} disabled={!range.start || !range.end} disabledReason="Choose the pickup and return days first">
            Use these dates
          </Button>
        </div>
      </div>
    </div>
  );
}
