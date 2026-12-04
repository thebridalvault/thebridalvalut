'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { formatDayLabel, formatInstantStable, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import { PUBLIC_SETTINGS_KEY } from '@/lib/query-keys';
import { api, errorMessage, type PublicSettings } from '@/services';

interface StoreContextValue {
  /** Null until GET /api/settings/public answers. */
  settings: PublicSettings | null;
  /** Set when the settings failed to load and nothing is cached: screens waiting on them show StoreSettingsError. */
  error: unknown;
  /** Call after saving settings so currency, locale and timezone update everywhere. */
  refresh: () => void;
}

const StoreContext = createContext<StoreContextValue>({ settings: null, error: null, refresh: () => {} });

/** Store-wide formatting values (currency, locale, timezone) for screens that show money and dates. */
export function StoreProvider({ children }: { children: ReactNode }) {
  // Changes only when an admin saves settings (which calls refresh), so no refetch on tab focus.
  const { data, error, reload } = useQuery(PUBLIC_SETTINGS_KEY, () => api.settings.getPublic(), { revalidateOnFocus: false });
  const value = useMemo(() => ({ settings: data ?? null, error: data ? null : error, refresh: reload }), [data, error, reload]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const { settings, error, refresh } = useContext(StoreContext);
  return useMemo(() => {
    const locale = settings?.locale;
    const timeZone = settings?.timezone;
    return {
      settings,
      error,
      refresh,
      money: (minor: number) => (settings ? formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale }) : '…'),
      day: (d: IsoDay, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => formatDayLabel(d, opts, locale),
      instant: (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) => formatInstantStable(iso, opts, locale, timeZone),
    };
  }, [settings, error, refresh]);
}

/** For a part of a screen that can't render without the store's timezone or currency (today, money). */
export function StoreSettingsError({ what }: { what: string }) {
  const { error, refresh } = useStore();
  return (
    <EmptyState
      tone="error"
      icon={<AlertCircle />}
      title={`Couldn’t load ${what}`}
      description={errorMessage(error)}
      action={<Button variant="outline" size="sm" onClick={refresh}>Try again</Button>}
    />
  );
}

/** Money in the store currency. Shows a short placeholder until settings load. */
export function StoreMoney({ amount, className }: { amount: number; className?: string }) {
  const { settings } = useStore();
  if (!settings) return <Skeleton shape="rect" className="inline-block h-4 w-16 align-middle" />;
  return <Money amount={amount} currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} className={className} />;
}
