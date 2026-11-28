'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSession } from '@/components/auth/SessionProvider';
import { useStoreToday } from '@/hooks/useStoreToday';
import { formatDayLabel, toStoreDay, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import type { PosSettings } from '@/services/types';

export interface PosContextValue {
  settings: PosSettings;
  /** Store-local today (D-27). */
  today: IsoDay;
  isAdmin: boolean;
  /** The signed-in user's id (the "(you)" option under Closed by, D-207). */
  staffId: string | null;
  staffName: string;
  money: (minor: number) => string;
  day: (d: IsoDay, opts?: Intl.DateTimeFormatOptions) => string;
}

const PosContext = createContext<PosContextValue | null>(null);

/** Settings, formatting and the signed-in role for the register's components. */
export function PosProvider({ settings, children }: { settings: PosSettings; children: ReactNode }) {
  const { session } = useSession();
  const live = useStoreToday(settings.timezone);
  const today = live ?? toStoreDay(new Date(), settings.timezone);
  const role = session?.user.role;
  const name = session?.user.name ?? 'Staff';
  const userId = session?.user.id ?? null;
  const value = useMemo<PosContextValue>(
    () => ({
      settings,
      today,
      isAdmin: role === 'admin',
      staffId: userId,
      staffName: name,
      money: (minor) => formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale }),
      day: (d, opts = { day: 'numeric', month: 'short' }) => formatDayLabel(d, opts, settings.locale),
    }),
    [settings, today, role, name, userId]
  );
  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
}

export function usePos(): PosContextValue {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error('usePos must be used inside <PosProvider>');
  return ctx;
}
