import { keyAt } from '@/test/dom';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { ScanField } from '@/components/pos/ScanField';
import { SCAN_GAP_MS, createScanBurst, useScanCapture } from './useScanCapture';

/* The keyboard-wedge scanner rule (D-133, D-211), on its own and as the page-wide hook. */

MotionGlobalConfig.skipAnimations = true;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** Types `text` as a scanner would: 5 ms apart from `start`. Returns the time of the last key. */
function burst(b: ReturnType<typeof createScanBurst>, text: string, start: number, gap = 5, before = '') {
  let t = start;
  for (const ch of text) {
    b.key(ch, t, before);
    t += gap;
  }
  return t - gap;
}

describe('createScanBurst', () => {
  it('fast keys then a prompt Enter are a scan', () => {
    const b = createScanBurst();
    const last = burst(b, 'TBV0100214', 1000);
    assert.deepEqual(b.enter(last + 8), { code: 'TBV0100214', before: '' });
  });
  it('a person typing (keys further apart than SCAN_GAP_MS) is not', () => {
    const b = createScanBurst();
    const last = burst(b, 'ruby', 1000, SCAN_GAP_MS + 60);
    assert.equal(b.enter(last + 10), null);
  });
  it('fewer than four keys is not a scan', () => {
    const b = createScanBurst();
    const last = burst(b, 'TBV', 1000);
    assert.equal(b.enter(last + 5), null);
  });
  it('an Enter that comes long after the burst is not a scan', () => {
    const b = createScanBurst();
    const last = burst(b, 'TBV0100214', 1000);
    assert.equal(b.enter(last + SCAN_GAP_MS * 3 + 1), null);
  });
  it('a pause starts a new burst; the text before it is kept', () => {
    const b = createScanBurst();
    burst(b, 'lehe', 0, 200, '');
    const last = burst(b, 'TBV0100284', 2000, 4, 'lehe');
    assert.deepEqual(b.enter(last + 3), { code: 'TBV0100284', before: 'lehe' });
  });
  it('resets after Enter', () => {
    const b = createScanBurst();
    const last = burst(b, 'TBV0100214', 1000);
    b.enter(last + 5);
    assert.equal(b.enter(last + 6), null);
  });
  it('a render that delays handlers does not split the code (timestamps, not handler time)', () => {
    const b = createScanBurst();
    // Handlers ran late, but the keys arrived 5 ms apart: their timestamps say so.
    for (const [i, ch] of [...'TBV0100214'].entries()) b.key(ch, 500 + i * 5);
    assert.equal(b.enter(500 + 9 * 5 + 5)?.code, 'TBV0100214');
  });
});

describe('useScanCapture', () => {
  function type(text: string, start: number, gap = 5) {
    let t = start;
    for (const ch of text) {
      document.dispatchEvent(keyAt(ch, t));
      t += gap;
    }
    const enter = keyAt('Enter', t);
    document.dispatchEvent(enter);
    return enter;
  }

  it('calls onScan for a burst and stops the Enter', () => {
    const seen: string[] = [];
    renderHook(() => useScanCapture((c) => seen.push(c)));
    const enter = type('TBV0100354', 100);
    assert.deepEqual(seen, ['TBV0100354']);
    assert.equal(enter.defaultPrevented, true);
  });
  it('ignores typing and leaves its Enter alone', () => {
    const seen: string[] = [];
    renderHook(() => useScanCapture((c) => seen.push(c)));
    const enter = type('hello', 100, 150);
    assert.deepEqual(seen, []);
    assert.equal(enter.defaultPrevented, false);
  });
  it('does nothing while a dialog is open', () => {
    const seen: string[] = [];
    renderHook(() => useScanCapture((c) => seen.push(c)));
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    type('TBV0100354', 100);
    assert.deepEqual(seen, []);
  });
  it('does nothing when disabled, and stops listening on unmount', () => {
    const seen: string[] = [];
    const { rerender, unmount } = renderHook(({ on }) => useScanCapture((c) => seen.push(c), { enabled: on }), { initialProps: { on: false } });
    type('TBV0100354', 100);
    rerender({ on: true });
    type('TBV0100355', 1000);
    unmount();
    type('TBV0100356', 2000);
    assert.deepEqual(seen, ['TBV0100355']);
  });
  it('shortcut chords are not part of a code', () => {
    const seen: string[] = [];
    renderHook(() => useScanCapture((c) => seen.push(c)));
    document.dispatchEvent(keyAt('k', 100, { ctrlKey: true }));
    type('TBV0100354', 102);
    assert.deepEqual(seen, ['TBV0100354']);
  });
  it('always calls the latest callback', () => {
    const seen: string[] = [];
    const { rerender } = renderHook(({ tag }) => useScanCapture((c) => seen.push(`${tag}:${c}`)), { initialProps: { tag: 'a' } });
    rerender({ tag: 'b' });
    type('TBV0100354', 100);
    assert.deepEqual(seen, ['b:TBV0100354']);
  });
});

describe('ScanField', () => {
  function Harness({ onScan, onSubmitText }: { onScan: (c: string) => void; onSubmitText: (t: string) => void }) {
    const [value, setValue] = useState('');
    return <ScanField value={value} onValueChange={setValue} onScan={onScan} onSubmitText={onSubmitText} />;
  }

  /** A key as the browser delivers it: to the focused element, then typed into it unless prevented. */
  function press(key: string, at: number) {
    const target = (document.activeElement as HTMLElement | null) ?? document.body;
    const e = keyAt(key, at);
    act(() => {
      target.dispatchEvent(e);
    });
    if (key.length === 1 && !e.defaultPrevented && target instanceof HTMLInputElement) fireEvent.change(target, { target: { value: target.value + key } });
  }
  function setup() {
    const scans: string[] = [];
    const texts: string[] = [];
    const { getByLabelText } = render(<Harness onScan={(c) => scans.push(c)} onSubmitText={(t) => texts.push(t)} />);
    return { scans, texts, input: getByLabelText(/Scan a tag/) as HTMLInputElement };
  }

  it('a scan into the field calls onScan and keeps the search text typed before it', () => {
    const { scans, texts, input } = setup();
    act(() => input.focus());
    let t = 0;
    for (const ch of 'veil') press(ch, (t += 300));
    t += 500; // the scanner fires a moment later
    for (const ch of 'TBV0100284') press(ch, (t += 5));
    press('Enter', t + 5);
    assert.deepEqual(scans, ['TBV0100284']);
    assert.deepEqual(texts, []);
    assert.equal(input.value, 'veil');
  });
  it('Enter on typed text searches instead', () => {
    const { scans, texts, input } = setup();
    act(() => input.focus());
    let t = 0;
    for (const ch of 'ruby') press(ch, (t += 250));
    press('Enter', t + 200);
    assert.deepEqual(scans, []);
    assert.deepEqual(texts, ['ruby']);
  });
  it('keys typed with nothing focused are routed into the field (global capture)', () => {
    const { scans, input } = setup();
    act(() => input.blur());
    let t = 0;
    for (const ch of 'TBV0100214') press(ch, (t += 5));
    assert.equal(document.activeElement, input);
    press('Enter', t + 5);
    assert.deepEqual(scans, ['TBV0100214']);
    assert.equal(input.value, '');
  });
});
