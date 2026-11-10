import type { ReactNode } from 'react';
import { Brand } from './Brand';

/** White card (colour-system.md); on desktop a black brand panel takes the left half. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-2">
      <aside className="on-dark relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white lg:flex">
        <Brand size="md" />
        <div className="flex max-w-md flex-col gap-6">
          <span aria-hidden="true" className="h-px w-16 bg-primary-on-dark" />
          <p className="font-display text-display-lg font-normal italic">Every gown, accounted for.</p>
          <p className="text-base text-ink-muted">Sales, rentals and inventory for the boutique team.</p>
        </div>
        <p className="text-xs uppercase tracking-eyebrow text-ink-muted">Staff &amp; admin</p>
      </aside>
      <main id="main" className="flex items-center justify-center bg-surface-muted px-4 py-12 sm:px-6">
        <div className="flex w-full max-w-modal-sm flex-col gap-8">
          <Brand size="lg" className="self-center lg:hidden" />
          <div className="rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
