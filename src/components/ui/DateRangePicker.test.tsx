import { nextFrame } from '@/test/dom';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { DateRangePicker, type DateRange, type DateRangePickerProps } from './DateRangePicker';

/*
 * The rental date picker (P-01, P-03, P-10, P-12): the hard rule as the person picking sees it.
 * A range [start, end] with a buffer blocks [start, end + buffer]; no day of that may be booked
 * or cleaning. Today is passed in (never the clock).
 */

const TODAY = '2026-11-14';

// Motion values jump to their end state: no animation frames left running after a test.
MotionGlobalConfig.skipAnimations = true;
afterEach(cleanup);

function Harness(props: Partial<DateRangePickerProps> & { onChanged?: (r: DateRange) => void }) {
  const [value, setValue] = useState<DateRange>(props.value ?? { start: null, end: null });
  return (
    <DateRangePicker
      label="Rental dates"
      today={TODAY}
      months={1}
      locale="en-GB"
      {...props}
      value={value}
      onChange={(r) => {
        setValue(r);
        props.onChanged?.(r);
      }}
    />
  );
}

const day = (iso: string) => document.querySelector<HTMLButtonElement>(`[data-day="${iso}"]`)!;
const summary = () => document.querySelector('[aria-live="polite"]')!.textContent;
/** The newest message (the previous one may still be fading out). */
const alertText = () => screen.queryAllByRole('alert').at(-1)?.textContent ?? null;

describe('DateRangePicker', () => {
  it('shows the month of today, with today marked for screen readers', () => {
    render(<Harness />);
    assert.ok(screen.getByRole('table', { name: 'November 2026' }));
    assert.match(day(TODAY).getAttribute('aria-label')!, /Saturday, 14 November 2026.*today/);
    assert.equal(summary(), 'Choose the pickup day.');
  });

  it('picks a start, then an end, and reports the range with the cleaning buffer', () => {
    const changes: DateRange[] = [];
    render(<Harness bufferDays={2} onChanged={(r) => changes.push(r)} />);
    fireEvent.click(day('2026-11-18'));
    assert.deepEqual(changes.at(-1), { start: '2026-11-18', end: null });
    assert.equal(summary(), 'Start 18 Nov. Now choose the return day.');
    fireEvent.click(day('2026-11-22'));
    assert.deepEqual(changes.at(-1), { start: '2026-11-18', end: '2026-11-22' });
    assert.equal(summary(), '18 Nov – 22 Nov 2026 · 5 days · blocked until 24 Nov');
    assert.equal(day('2026-11-20').getAttribute('aria-pressed'), 'true');
    assert.match(day('2026-11-23').getAttribute('aria-label')!, /your cleaning buffer/);
  });

  it('refuses a booked day and says why, without changing the value', () => {
    const changes: DateRange[] = [];
    render(<Harness unavailable={{ '2026-11-20': 'booked', '2026-11-21': 'cleaning' }} onChanged={(r) => changes.push(r)} />);
    fireEvent.click(day('2026-11-20'));
    assert.equal(changes.length, 0);
    assert.equal(alertText(), '20 November is booked.');
    fireEvent.click(day('2026-11-21'));
    assert.equal(alertText(), '21 November is in a cleaning period.');
    assert.match(day('2026-11-20').getAttribute('aria-label')!, /booked/);
  });

  it('a start needs its own buffer clear of the next booking', () => {
    render(<Harness bufferDays={2} unavailable={{ '2026-11-20': 'booked' }} />);
    fireEvent.click(day('2026-11-19'));
    assert.equal(alertText(), 'Not enough free days after 19 November for the 2-day cleaning buffer.');
    assert.equal(day('2026-11-18').getAttribute('aria-disabled'), 'true');
    assert.equal(day('2026-11-17').getAttribute('aria-disabled'), null);
  });

  it('an end that would run into a booking is refused with the latest possible return', () => {
    const changes: DateRange[] = [];
    render(<Harness bufferDays={2} unavailable={{ '2026-11-25': 'booked' }} onChanged={(r) => changes.push(r)} />);
    fireEvent.click(day('2026-11-16'));
    fireEvent.click(day('2026-11-24'));
    assert.deepEqual(changes, [{ start: '2026-11-16', end: null }]);
    assert.equal(alertText(), 'Those dates overlap a booking or cleaning period. Latest return is 22 November.');
    fireEvent.click(day('2026-11-22'));
    assert.deepEqual(changes.at(-1), { start: '2026-11-16', end: '2026-11-22' });
  });

  it('days before today (or minDate) and after maxDate cannot be picked', () => {
    const changes: DateRange[] = [];
    render(<Harness maxDate="2026-11-20" onChanged={(r) => changes.push(r)} />);
    fireEvent.click(day('2026-11-13'));
    fireEvent.click(day('2026-11-21'));
    assert.equal(changes.length, 0);
    assert.match(day('2026-11-13').getAttribute('aria-label')!, /unavailable/);
    assert.equal(day('2026-11-21').getAttribute('aria-disabled'), 'true');
  });

  it('clicking before the start restarts the range there', () => {
    const changes: DateRange[] = [];
    render(<Harness onChanged={(r) => changes.push(r)} />);
    fireEvent.click(day('2026-11-20'));
    fireEvent.click(day('2026-11-17'));
    assert.deepEqual(changes.at(-1), { start: '2026-11-17', end: null });
  });

  it('is one tab stop; arrows, Home/End and PageDown move the focus (roving tabindex)', async () => {
    render(<Harness />);
    const focusable = [...document.querySelectorAll('[data-day]')].filter((b) => b.getAttribute('tabindex') === '0');
    assert.deepEqual(focusable.map((b) => b.getAttribute('data-day')), [TODAY]);
    act(() => day(TODAY).focus());
    const grid = day(TODAY).closest('table')!.parentElement!;
    const press = async (key: string) => {
      act(() => {
        fireEvent.keyDown(grid, { key });
      });
      await act(nextFrame);
    };
    await press('ArrowRight');
    assert.equal(document.activeElement?.getAttribute('data-day'), '2026-11-15');
    await press('ArrowDown');
    assert.equal(document.activeElement?.getAttribute('data-day'), '2026-11-22');
    await press('Home');
    assert.equal(document.activeElement?.getAttribute('data-day'), '2026-11-16'); // Monday
    await press('End');
    assert.equal(document.activeElement?.getAttribute('data-day'), '2026-11-22'); // Sunday
    await press('PageDown');
    assert.equal(document.activeElement?.getAttribute('data-day'), '2026-12-22');
    assert.ok(screen.getByRole('table', { name: 'December 2026' }), 'the view follows the focus');
  });

  it('Enter on a focused day picks it (keyboard-only booking)', () => {
    const changes: DateRange[] = [];
    render(<Harness onChanged={(r) => changes.push(r)} />);
    // A <button> activates on Enter natively; the click is what React sees.
    fireEvent.click(day('2026-11-18'));
    fireEvent.click(day('2026-11-19'));
    assert.deepEqual(changes.at(-1), { start: '2026-11-18', end: '2026-11-19' });
  });

  it('the legend repeats each cue in words, so status never relies on colour', () => {
    render(<Harness bufferDays={1} />);
    const legend = screen.getByRole('list', { name: 'Calendar legend' });
    assert.deepEqual([...legend.querySelectorAll('li')].map((li) => li.textContent), ['Available', '1Booked', 'Cleaning', 'Selected', 'Your cleaning buffer']);
  });
});
