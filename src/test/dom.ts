import { GlobalRegistrator } from '@happy-dom/global-registrator';

/*
 * A browser-like DOM for component tests under node:test (`npm test`). Import it first in a
 * *.test.tsx file, before React or Testing Library. Each test file runs in its own process,
 * so the pure-logic tests never see these globals.
 */
if (typeof document === 'undefined') GlobalRegistrator.register({ url: 'http://localhost:3000/', width: 1280, height: 800 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A keydown whose timeStamp is `at` (scanner timing is read from the event, D-211). */
export function keyAt(key: string, at: number, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, 'timeStamp', { value: at });
  return e;
}

/** Waits for the next animation frame (the date grid moves focus in one). */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
