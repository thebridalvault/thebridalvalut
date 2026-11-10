import type { ReactNode } from 'react';
import { Brand } from './Brand';

/*
 * Client-facing tablet frame. Comfortable density (56px targets), no hover-only
 * affordances, dvh so it fits any browser chrome or none (kiosk / guided access).
 * Screens choose their own surface (colour-system.md): the attract screen is black,
 * browsing screens are white (KioskBrowseFrame).
 */
export function KioskShell({ children }: { children: ReactNode }) {
  return (
    <div data-density="comfortable" className="relative flex min-h-dvh touch-manipulation select-none flex-col overscroll-none">
      {children}
    </div>
  );
}

export interface KioskBrowseFrameProps {
  children: ReactNode;
  /** Header actions, e.g. the wishlist counter (K-03). */
  actions?: ReactNode;
}

/** White browsing surface with the wordmark header (K-03 to K-06). */
export function KioskBrowseFrame({ children, actions }: KioskBrowseFrameProps) {
  return (
    <div className="safe-area flex flex-1 flex-col bg-bg text-fg">
      <header className="flex items-center justify-between gap-6 px-6 py-6 md:px-12 md:py-8">
        <Brand size="lg" />
        {actions && <div className="flex items-center gap-3">{actions}</div>}
      </header>
      <main id="main" className="flex flex-1 flex-col px-6 pb-10 md:px-12">
        {children}
      </main>
    </div>
  );
}
