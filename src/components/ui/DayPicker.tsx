'use client';

import type { IsoDay } from '@/lib/day';
import { DateRangePicker } from './DateRangePicker';

export interface DayPickerProps {
  value: IsoDay | null;
  onChange: (day: IsoDay) => void;
  /** Store-local today from toStoreDay(). */
  today: IsoDay;
  minDate?: IsoDay;
  maxDate?: IsoDay;
  /** Accessible name, e.g. "Measured on". */
  label: string;
  locale?: string;
  /** Days that can't be picked (shown greyed, announced as unavailable). */
  isDisabled?: (day: IsoDay) => boolean;
  className?: string;
}

/**
 * One day, on the range picker's calendar (same keyboard model and look): the first click
 * picks the day, so start and end are always the same day.
 */
export function DayPicker({ value, onChange, today, minDate, maxDate, label, locale, isDisabled, className }: DayPickerProps) {
  return (
    <DateRangePicker
      label={label}
      value={{ start: value, end: value }}
      onChange={(r) => r.start && onChange(r.start)}
      today={today}
      minDate={minDate}
      maxDate={maxDate}
      locale={locale}
      months={1}
      hideLegend
      neutral
      isDisabled={isDisabled}
      summary={value ? new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`)) : 'Choose a day.'}
      className={className}
    />
  );
}
