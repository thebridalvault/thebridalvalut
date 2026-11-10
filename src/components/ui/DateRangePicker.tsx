'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  addDays,
  addMonths,
  daysInMonth,
  diffDays,
  formatDayLabel,
  parseDay,
  startOfMonth,
  weekdayMon,
  type IsoDay,
} from '@/lib/day';
import { overlay, shake } from '@/lib/motion';
import { IconButton } from './IconButton';

export type DayAvailability = 'booked' | 'cleaning';

export interface DateRange {
  start: IsoDay | null;
  end: IsoDay | null;
}

export interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** Store-local today from toStoreDay(). Required: the picker never reads the clock. */
  today: IsoDay;
  /** Days already blocked by other bookings, e.g. derived from GET /api/products/[id]/availability. */
  unavailable?: Partial<Record<IsoDay, DayAvailability>>;
  /** Extra non-selectable days (closures etc.). */
  isDisabled?: (day: IsoDay) => boolean;
  /** Earliest selectable day. Defaults to `today`. */
  minDate?: IsoDay;
  maxDate?: IsoDay;
  /**
   * Cleaning buffer to apply after the chosen end. The request blocks
   * [start, end + bufferDays]; no day in that window may be unavailable.
   */
  bufferDays?: number;
  months?: 1 | 2;
  /** Accessible name, e.g. "Rental dates". */
  label: string;
  locale?: string;
  /** Hide the availability legend (e.g. when `unavailable` is not used). */
  hideLegend?: boolean;
  /** Replaces the live summary under the calendar (e.g. one day picked, DayPicker). */
  summary?: string;
  /** Selectable days look plain instead of "available" (when the calendar isn't about availability). */
  neutral?: boolean;
  className?: string;
}

type DayKind = 'available' | 'booked' | 'cleaning' | 'disabled';

const WEEKDAYS = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']; // a Monday..Sunday, for labels only

export function DateRangePicker({
  value,
  onChange,
  today,
  unavailable = {},
  isDisabled,
  minDate,
  maxDate,
  bufferDays = 0,
  months = 2,
  label,
  locale,
  hideLegend,
  summary: summaryOverride,
  neutral,
  className,
}: DateRangePickerProps) {
  const base = useId();
  const min = minDate ?? today;
  const [view, setView] = useState<IsoDay>(startOfMonth(value.start ?? today));
  const [focusDay, setFocusDay] = useState<IsoDay>(value.start ?? (parseDay(today) < parseDay(min) ? min : today));
  const [hover, setHover] = useState<IsoDay | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const controls = useAnimationControls();

  const fmt = (d: IsoDay, opts: Intl.DateTimeFormatOptions) => formatDayLabel(d, opts, locale);

  function kindOf(day: IsoDay): DayKind {
    if (parseDay(day) < parseDay(min) || (maxDate && parseDay(day) > parseDay(maxDate)) || isDisabled?.(day)) return 'disabled';
    return unavailable[day] ?? 'available';
  }

  /**
   * With a start chosen, the latest end whose window [start, end + buffer] stays clear of
   * other bookings' windows. Closures (isDisabled) don't cut a rental short; maxDate does.
   */
  const maxEnd = useMemo(() => {
    if (!value.start || value.end) return null;
    for (let i = 0; i <= 366; i++) {
      const d = addDays(value.start, i);
      if (maxDate && parseDay(d) > parseDay(maxDate)) return maxDate;
      if (unavailable[d]) return addDays(d, -bufferDays - 1);
    }
    return addDays(value.start, 366);
  }, [value.start, value.end, bufferDays, unavailable, maxDate]);

  function selectable(day: IsoDay): boolean {
    if (kindOf(day) !== 'available') return false;
    if (value.start && !value.end && parseDay(day) >= parseDay(value.start)) {
      return maxEnd !== null && parseDay(day) <= parseDay(maxEnd);
    }
    // A start day needs its own window [day, day + buffer] clear.
    for (let i = 1; i <= bufferDays; i++) if (unavailable[addDays(day, i)]) return false;
    return true;
  }

  function reject(text: string) {
    setMessage(text);
    void controls.start(shake);
  }

  function choose(day: IsoDay) {
    const kind = kindOf(day);
    if (kind === 'booked' || kind === 'cleaning') return reject(`${fmt(day, { day: 'numeric', month: 'long' })} is ${kind === 'booked' ? 'booked' : 'in a cleaning period'}.`);
    if (kind === 'disabled') return;
    if (!value.start || value.end || parseDay(day) < parseDay(value.start)) {
      if (!selectable(day)) return reject(`Not enough free days after ${fmt(day, { day: 'numeric', month: 'long' })} for the ${bufferDays}-day cleaning buffer.`);
      setMessage(null);
      onChange({ start: day, end: null });
      return;
    }
    if (!selectable(day)) {
      return reject(
        maxEnd && parseDay(maxEnd) >= parseDay(value.start)
          ? `Those dates overlap a booking or cleaning period. Latest return is ${fmt(maxEnd, { day: 'numeric', month: 'long' })}.`
          : 'Those dates overlap a booking or cleaning period.'
      );
    }
    setMessage(null);
    onChange({ start: value.start, end: day });
  }

  function moveFocus(day: IsoDay) {
    setFocusDay(day);
    const first = parseDay(view);
    const last = parseDay(addMonths(view, months)) - 1;
    if (parseDay(day) < first) setView(startOfMonth(day));
    else if (parseDay(day) > last) setView(addMonths(startOfMonth(day), -(months - 1)));
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus());
  }

  function onKeyDown(e: KeyboardEvent) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) { e.preventDefault(); moveFocus(addDays(focusDay, step[e.key]!)); }
    else if (e.key === 'Home') { e.preventDefault(); moveFocus(addDays(focusDay, -weekdayMon(focusDay))); }
    else if (e.key === 'End') { e.preventDefault(); moveFocus(addDays(focusDay, 6 - weekdayMon(focusDay))); }
    else if (e.key === 'PageUp') { e.preventDefault(); moveFocus(addMonths(focusDay, -1).slice(0, 8) + focusDay.slice(8)); }
    else if (e.key === 'PageDown') { e.preventDefault(); moveFocus(addMonths(focusDay, 1).slice(0, 8) + focusDay.slice(8)); }
  }

  // Range to paint: the chosen range, or a live preview while picking the end.
  const previewEnd = value.end ?? (value.start && hover && parseDay(hover) >= parseDay(value.start) && selectable(hover) ? hover : null);
  const rangeEnd = previewEnd ?? value.start;
  const bufferFrom = rangeEnd && bufferDays > 0 ? addDays(rangeEnd, 1) : null;
  const bufferTo = rangeEnd && bufferDays > 0 ? addDays(rangeEnd, bufferDays) : null;

  const inRange = (d: IsoDay) => !!value.start && !!rangeEnd && parseDay(d) >= parseDay(value.start) && parseDay(d) <= parseDay(rangeEnd);
  const inBuffer = (d: IsoDay) => !!bufferFrom && !!bufferTo && parseDay(d) >= parseDay(bufferFrom) && parseDay(d) <= parseDay(bufferTo);

  const span = value.start && value.end ? diffDays(value.start, value.end) + 1 : 0;
  const summary =
    summaryOverride !== undefined
      ? summaryOverride
      : value.start && value.end
      ? `${fmt(value.start, { day: 'numeric', month: 'short' })} – ${fmt(value.end, { day: 'numeric', month: 'short', year: 'numeric' })} · ${span} ${span === 1 ? 'day' : 'days'}${
          bufferDays ? ` · blocked until ${fmt(addDays(value.end, bufferDays), { day: 'numeric', month: 'short' })}` : ''
        }`
      : value.start
        ? `Start ${fmt(value.start, { day: 'numeric', month: 'short' })}. Now choose the return day.`
        : 'Choose the pickup day.';

  const monthStarts = Array.from({ length: months }, (_, i) => addMonths(view, i));

  return (
    <div className={cn('flex flex-col gap-3', className)} role="group" aria-labelledby={`${base}-label`}>
      <div className="flex items-center justify-between gap-2">
        <p id={`${base}-label`} className="text-sm font-medium text-fg">
          {label}
        </p>
        <div className="flex gap-1">
          <IconButton label="Previous month" icon={<ChevronLeft />} variant="outline" size="sm" onClick={() => setView(addMonths(view, -1))} />
          <IconButton label="Next month" icon={<ChevronRight />} variant="outline" size="sm" onClick={() => setView(addMonths(view, 1))} />
        </div>
      </div>

      <motion.div ref={gridRef} animate={controls} onKeyDown={onKeyDown} className={cn('grid gap-6', months === 2 && 'md:grid-cols-2')}>
        {monthStarts.map((m) => {
          const lead = weekdayMon(m);
          const total = daysInMonth(m);
          const cells: (IsoDay | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: total }, (_, i) => addDays(m, i))];
          while (cells.length % 7) cells.push(null);
          const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
          const title = fmt(m, { month: 'long', year: 'numeric' });
          return (
            <table key={m} className="w-full table-fixed border-separate border-spacing-y-1" aria-label={title}>
              <caption className="pb-2 text-left font-display text-xl font-medium text-fg">{title}</caption>
              <thead>
                <tr>
                  {WEEKDAYS.map((d) => (
                    <th key={d} scope="col" className="pb-1 text-xs font-medium text-fg-subtle">
                      <abbr title={fmt(d, { weekday: 'long' })} className="no-underline">
                        {fmt(d, { weekday: 'narrow' })}
                      </abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((week, wi) => (
                  <tr key={wi}>
                    {week.map((day, di) => {
                      if (!day) return <td key={di} />;
                      const kind = kindOf(day);
                      const isStart = day === value.start;
                      const isEnd = day === (value.end ?? null);
                      const range = inRange(day);
                      const buffer = !range && inBuffer(day);
                      const canPick = selectable(day);
                      const isToday = day === today;
                      const stateText = [
                        isStart && 'pickup day',
                        isEnd && 'return day',
                        range && !isStart && !isEnd && 'in range',
                        buffer && 'your cleaning buffer',
                        kind === 'booked' && 'booked',
                        kind === 'cleaning' && 'cleaning',
                        kind === 'disabled' && 'unavailable',
                        kind === 'available' && !canPick && !range && 'not available for these dates',
                        isToday && 'today',
                      ]
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <td key={day} className="p-0">
                          <button
                            type="button"
                            data-day={day}
                            tabIndex={day === focusDay ? 0 : -1}
                            aria-label={`${fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${stateText ? `, ${stateText}` : ''}`}
                            aria-pressed={isStart || isEnd || range}
                            aria-disabled={!canPick && !range ? true : undefined}
                            onClick={() => { setFocusDay(day); choose(day); }}
                            onMouseEnter={() => setHover(day)}
                            onMouseLeave={() => setHover(null)}
                            onFocus={() => { setFocusDay(day); setHover(day); }}
                            className={cn(
                              'relative flex h-target w-full items-center justify-center text-sm tabular transition-colors duration-fast',
                              'outline-none focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                              kind === 'available' && !range && !buffer && (neutral ? 'bg-surface text-fg hover:bg-surface-hover' : 'bg-cal-available-bg text-cal-available-fg hover:bg-surface-hover'),
                              kind === 'available' && !canPick && !range && !buffer && 'cursor-not-allowed bg-surface text-fg-disabled hover:bg-surface',
                              kind === 'booked' && 'cursor-not-allowed bg-cal-booked-bg text-cal-booked-fg line-through',
                              kind === 'cleaning' && 'pattern-cleaning cursor-not-allowed bg-cal-cleaning-bg text-cal-cleaning-fg',
                              kind === 'disabled' && 'cursor-not-allowed text-fg-disabled',
                              range && 'bg-surface-sunken text-fg',
                              buffer && kind === 'available' && 'pattern-cleaning bg-cal-cleaning-bg text-cal-cleaning-fg outline-dashed outline-1 -outline-offset-2 outline-cal-cleaning-fg',
                              (isStart || isEnd) && 'rounded-md bg-cal-selected-bg font-semibold text-cal-selected-fg',
                              isStart && previewEnd && previewEnd !== value.start && 'rounded-r-none',
                              isEnd && 'rounded-l-none',
                              !isStart && !isEnd && !range && !buffer && 'rounded-md'
                            )}
                          >
                            {Number(day.slice(8))}
                            {isToday && <span aria-hidden="true" className={cn('absolute bottom-1 size-1 rounded-full', isStart || isEnd ? 'bg-cal-selected-fg' : 'bg-fg')} />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      </motion.div>

      <p className="text-sm text-fg-secondary tabular" aria-live="polite">
        {summary}
      </p>
      <AnimatePresence initial={false}>
        {message && (
          <motion.p key={message} variants={overlay} initial="hidden" animate="show" exit="exit" role="alert" className="flex items-start gap-1.5 text-sm font-medium text-danger-text">
            <AlertCircle className="mt-px size-4 shrink-0" aria-hidden="true" />
            {message}
          </motion.p>
        )}
      </AnimatePresence>

      {!hideLegend && <CalendarLegend showBuffer={bufferDays > 0} />}
    </div>
  );
}

/** Legend swatches repeat each day's cue (hatch, strikethrough, dashed edge), so the key works without colour. */
export function CalendarLegend({ showBuffer }: { showBuffer?: boolean }) {
  const items = [
    { label: 'Available', swatch: 'bg-cal-available-bg' },
    { label: 'Booked', swatch: 'bg-cal-booked-bg', mark: '1' },
    { label: 'Cleaning', swatch: 'pattern-cleaning bg-cal-cleaning-bg' },
    { label: 'Selected', swatch: 'bg-cal-selected-bg' },
    ...(showBuffer ? [{ label: 'Your cleaning buffer', swatch: 'pattern-cleaning bg-cal-cleaning-bg outline-dashed outline-1 -outline-offset-2 outline-cal-cleaning-fg' }] : []),
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg-secondary" aria-label="Calendar legend">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-2">
          <span aria-hidden="true" className={cn('inline-flex size-5 items-center justify-center rounded-sm border border-line text-xs tabular text-cal-booked-fg line-through', i.swatch)}>
            {i.mark}
          </span>
          {i.label}
        </li>
      ))}
    </ul>
  );
}
