'use client';

import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

let root: Root | null = null;

/**
 * Prints one document (D-192): renders it into a body-level `.print-root` (globals.css, A4) and
 * opens the browser's print dialog. A module function, not a hook, so a toast action can print
 * after the dialog that made the receipt has closed. Documents take everything as props.
 */
export function printDocument(node: ReactNode) {
  let el = document.getElementById('print-root');
  if (!el || !root) {
    el = document.createElement('div');
    el.id = 'print-root';
    el.className = 'print-root';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    root = createRoot(el);
  }
  flushSync(() =>
    root!.render(
      <>
        <style>{'@page { size: A4; margin: 14mm; }'}</style>
        {node}
      </>
    )
  );
  // Cleared afterwards, so a later print elsewhere (labels, AD-05) never includes it.
  window.addEventListener('afterprint', () => root?.render(null), { once: true });
  window.print();
}
