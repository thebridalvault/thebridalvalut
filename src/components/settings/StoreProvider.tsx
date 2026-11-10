'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Money } from '@/components/ui/Money';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { formatDayLabel, formatInstant, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import { api, type PublicSettings } from '@/services';

interface StoreContextValue {
  /** Null until GET /api/settings/public answers. */
  settings: PublicSettings | null;
  /** Call after saving settings so currency, locale and timezone update everywhere. */
  refresh: () => void;
}

const StoreContext = createContext<StoreContextValue>({ settings: null, refresh: () => {} });

/** Store-wide formatting values (currency, locale, timezone) for screens that show money and dates. */
export function StoreProvider({ children }: { children: ReactNode }) {
  // Changes only when an admin saves settings (which calls refresh), so no refetch on tab focus.
  const { data, reload } = useQuery('settings/public', () => api.settings.getPublic(), { revalidateOnFocus: false });
  const value = useMemo(() => ({ settings: data ?? null, refresh: reload }), [data, reload]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const { settings, refresh } = useContext(StoreContext);
  return useMemo(() => {
    const locale = settings?.locale;
    const timeZone = settings?.timezone;
    return {
      settings,
      refresh,
      money: (minor: number) => (settings ? formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale }) : '…'),
      day: (d: IsoDay, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => formatDayLabel(d, opts, locale),
      instant: (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) => formatInstant(iso, opts, locale, timeZone),
    };
  }, [settings, refresh]);
}

/** Money in the store currency. Shows a short placeholder until settings load. */
export function StoreMoney({ amount, className }: { amount: number; className?: string }) {
  const { settings } = useStore();
  if (!settings) return <Skeleton shape="rect" className="inline-block h-4 w-16 align-middle" />;
  return <Money amount={amount} currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} className={className} />;
}
