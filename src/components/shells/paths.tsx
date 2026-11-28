'use client';

import { createContext, useContext, type ReactNode } from 'react';

/*
 * D-212: bookings, customers and orders are one set of screens (D-140) shown in two shells. The
 * shell says where they live, so a link from a screen stays in the shell it was opened in: the
 * POS top bar for staff at the counter, the admin sidebar for the back office.
 */
export type ScreenArea = 'admin' | 'pos';

export interface ScreenPaths {
  area: ScreenArea;
  bookings: string;
  booking: (id: string) => string;
  invoice: (id: string) => string;
  customers: string;
  customer: (id: string) => string;
}

const pathsFor = (base: string, area: ScreenArea): ScreenPaths => ({
  area,
  bookings: `${base}/bookings`,
  booking: (id) => `${base}/bookings/${id}`,
  invoice: (id) => `${base}/bookings/${id}/invoice`,
  customers: `${base}/customers`,
  customer: (id) => `${base}/customers/${id}`,
});

const PATHS: Record<ScreenArea, ScreenPaths> = { admin: pathsFor('/admin', 'admin'), pos: pathsFor('/pos', 'pos') };

const ScreenAreaContext = createContext<ScreenArea>('admin');

export function ScreenAreaProvider({ area, children }: { area: ScreenArea; children: ReactNode }) {
  return <ScreenAreaContext.Provider value={area}>{children}</ScreenAreaContext.Provider>;
}

/** Where the shared screens live in the current shell (admin by default). */
export function usePaths(): ScreenPaths {
  return PATHS[useContext(ScreenAreaContext)];
}
