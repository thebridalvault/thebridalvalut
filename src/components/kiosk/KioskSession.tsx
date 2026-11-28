'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { lazyComponent } from '@/components/lazy';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { formatDayLabel, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import { api, type KioskSettings } from '@/services';
import { DEVICE_REVOKED_EVENT } from '@/services/http';
import { useKioskWishlist } from '@/stores/useKioskWishlist';
import { kioskKeys } from './data';
import { IdleWarning } from './IdleWarning';
import { resetReveal } from './reveal';
import { StaffExit } from './StaffExit';

/*
 * The kiosk session (K-02 to K-06). Holds what every kiosk screen shares: the kiosk settings,
 * money and date formatting, the wishlist drawer, announcements, and the reset that wipes a
 * customer's session (E23). Also locks the tablet down while the kiosk is open: no page zoom,
 * pull-to-refresh, long-press menu or text selection, and the idle reset.
 */

const WishlistDrawer = lazyComponent(() => import('./WishlistDrawer').then((m) => m.WishlistDrawer));

interface KioskContextValue {
  /** Null until GET /api/kiosk/settings answers (or when it can't, offline on a cold start). */
  settings: KioskSettings | null;
  /** Store-local today; null until the timezone is known. */
  today: IsoDay | null;
  money: (minor: number) => string;
  day: (d: IsoDay, opts?: Intl.DateTimeFormatOptions) => string;
  openWishlist: () => void;
  /** Read aloud by screen readers (polite). */
  announce: (text: string) => void;
  /** Clears the wishlist and the customer's date checks, then returns to the attract screen. */
  resetSession: () => void;
}

const KioskContext = createContext<KioskContextValue | null>(null);

export function useKiosk(): KioskContextValue {
  const value = useContext(KioskContext);
  if (!value) throw new Error('useKiosk() needs <KioskSession>');
  return value;
}

/** While the kiosk is mounted: comfortable density for portals too, and no zoom, menus or selection. */
function useLockdown() {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = 'comfortable';
    root.classList.add('kiosk-lock');
    const prevent = (e: Event) => e.preventDefault();
    // Two fingers anywhere: never zoom the page (iOS ignores touch-action for this). The gallery
    // still gets the pointer events for its own pinch zoom.
    const onTouchMove = (e: TouchEvent) => e.touches.length > 1 && e.preventDefault();
    const onSelectStart = (e: Event) => !(e.target instanceof Element && e.target.closest('input, textarea')) && e.preventDefault();
    document.addEventListener('contextmenu', prevent);
    document.addEventListener('gesturestart', prevent);
    document.addEventListener('dragstart', prevent);
    document.addEventListener('selectstart', onSelectStart);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      delete root.dataset.density;
      root.classList.remove('kiosk-lock');
      document.removeEventListener('contextmenu', prevent);
      document.removeEventListener('gesturestart', prevent);
      document.removeEventListener('dragstart', prevent);
      document.removeEventListener('selectstart', onSelectStart);
      document.removeEventListener('touchmove', onTouchMove);
    };
  }, []);
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/** True once nobody has touched the screen for `seconds` (checked once a second, no re-render per touch). */
function useIdle(enabled: boolean, seconds: number) {
  const [idle, setIdle] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    last.current = Date.now();
    const bump = () => {
      last.current = Date.now();
    };
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, bump, { passive: true, capture: true });
    const id = window.setInterval(() => Date.now() - last.current >= seconds * 1000 && setIdle(true), 1000);
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, bump, { capture: true });
      window.clearInterval(id);
    };
  }, [enabled, seconds]);
  const resume = useCallback(() => {
    last.current = Date.now();
    setIdle(false);
  }, []);
  return { idle: enabled && idle, resume };
}

export function KioskSession({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { mutate } = useSWRConfig();
  const { data: settings } = useQuery(kioskKeys.settings, () => api.kiosk.settings(), { revalidateOnFocus: false });
  const today = useStoreToday(settings?.timezone);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [message, setMessage] = useState('');

  useLockdown();

  useEffect(() => {
    void useKioskWishlist.persist.rehydrate();
    // The drawer is one tap away on every screen: fetch its code once the first screen is up.
    const id = window.setTimeout(() => void WishlistDrawer.preload(), 1500);
    return () => window.clearTimeout(id);
  }, []);

  const resetSession = useCallback(() => {
    setWishlistOpen(false);
    useKioskWishlist.getState().reset();
    resetReveal();
    // The customer's date checks; the catalogue itself is public and stays cached.
    void mutate((key) => typeof key === 'string' && key.startsWith(kioskKeys.availabilityPrefix), undefined, { revalidate: false });
    router.replace('/kiosk');
  }, [mutate, router]);

  // Revoked or unpaired (G-06): wipe the customer's session and go to pairing with a full load,
  // so nothing from this kiosk's cache survives.
  useEffect(() => {
    const onRevoked = () => {
      useKioskWishlist.getState().reset();
      window.location.assign(new URL('/kiosk/pair', window.location.origin));
    };
    window.addEventListener(DEVICE_REVOKED_EVENT, onRevoked);
    return () => window.removeEventListener(DEVICE_REVOKED_EVENT, onRevoked);
  }, []);

  // The attract screen is the reset state (pairing is outside this layout).
  const browsing = pathname !== '/kiosk';
  const { idle, resume } = useIdle(browsing, settings?.idleSeconds ?? 60);

  const announce = useCallback((text: string) => {
    // A trailing zero-width space makes a repeated message count as new.
    setMessage((prev) => (prev === text ? `${text}​` : text));
  }, []);

  const value = useMemo<KioskContextValue>(() => {
    const locale = settings?.locale;
    return {
      settings: settings ?? null,
      today,
      money: (minor) => (settings ? formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale }, { wholeWithoutMinor: true }) : ''),
      day: (d, opts = { day: 'numeric', month: 'long' }) => formatDayLabel(d, opts, locale),
      openWishlist: () => setWishlistOpen(true),
      announce,
      resetSession,
    };
  }, [settings, today, announce, resetSession]);

  return (
    <KioskContext.Provider value={value}>
      {children}
      <WishlistDrawer open={wishlistOpen} onOpenChange={setWishlistOpen} />
      <IdleWarning
        open={idle}
        onStay={resume}
        onTimeout={() => {
          resume();
          resetSession();
        }}
      />
      <StaffExit onLeave={() => useKioskWishlist.getState().reset()} />
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {message}
      </p>
    </KioskContext.Provider>
  );
}
