'use client';

import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { DocFormat } from './Invoice';

let root: Root | null = null;

const PX_PER_MM = 96 / 25.4;

/**
 * @page for a document format (D-199). A4 has 14 mm margins. An 80 mm roll has no fixed
 * length, so the page is as long as the document (`heightPx`, measured on screen at true
 * size); thermal drivers and Puppeteer (preferCSSPageSize) both take a custom paper length.
 */
export function pageCss(format: DocFormat, heightPx?: number) {
  if (format === 'a4') return '@page { size: A4; margin: 14mm; }';
  const mm = Math.max(60, Math.ceil((heightPx ?? 0) / PX_PER_MM) + 2);
  return `@page { size: 80mm ${mm}mm; margin: 0; }`;
}

/**
 * Prints one document (D-192): renders it into a body-level `.print-root` (globals.css) and
 * opens the browser's print dialog. A module function, not a hook, so a toast action can print
 * after the dialog that made the receipt has closed. Documents take everything as props.
 */
export function printDocument(node: ReactNode, { format = 'a4' }: { format?: DocFormat } = {}) {
  let el = document.getElementById('print-root');
  if (!el || !root) {
    el = document.createElement('div');
    el.id = 'print-root';
    el.className = 'print-root';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    root = createRoot(el);
  }
  const render = (css: string) => flushSync(() => root!.render(<><style>{css}</style>{node}</>));
  render(pageCss(format));
  if (format === 'thermal') {
    // The root is hidden on screen; measure the roll's length from an off-screen copy at true size.
    el.style.cssText = 'display:block;position:absolute;left:-10000px;top:0';
    const height = (el.lastElementChild as HTMLElement | null)?.offsetHeight ?? 0;
    el.style.cssText = '';
    render(pageCss('thermal', height));
  }
  // Cleared afterwards, so a later print elsewhere (labels, AD-05) never includes it.
  window.addEventListener('afterprint', () => root?.render(null), { once: true });
  window.print();
}
