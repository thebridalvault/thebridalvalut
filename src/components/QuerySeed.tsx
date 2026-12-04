'use client';

import { createContext, Suspense, useContext, useMemo, type ReactNode } from 'react';

/*
 * First data sent with the page (docs/performance, D-381). A page's server component starts the
 * reads its screen makes first (src/server/page-data.ts) and passes the promises here, keyed by the
 * same cache keys the screen uses. useQuery reads a seed only when the cache has nothing for its
 * key: the screen then renders with data in the server's HTML instead of a skeleton followed by a
 * request. A seed that resolves to null (the read failed) is ignored and the screen asks itself.
 */

export type Seeds = Record<string, Promise<unknown> | undefined>;

interface SeedState {
  seeds: Seeds;
  /** Inside a Seeded fallback: queries report "loading" and don't fetch (the seeded copy will). */
  hold: boolean;
}

const SeedContext = createContext<SeedState>({ seeds: {}, hold: false });

export function QuerySeed({ seeds = {}, hold = false, children }: { seeds?: Seeds; hold?: boolean; children: ReactNode }) {
  const parent = useContext(SeedContext);
  const value = useMemo(() => ({ seeds: { ...parent.seeds, ...seeds }, hold: hold || parent.hold }), [parent, seeds, hold]);
  return <SeedContext.Provider value={value}>{children}</SeedContext.Provider>;
}

/**
 * A screen whose first data is `seeds`. While they stream, the same screen shows as its own loading
 * state (title, layout, a skeleton per section) instead of the route's full-page skeleton, so the
 * page's frame paints at once and each section fills in.
 */
export function Seeded({ seeds, children }: { seeds: Seeds; children: ReactNode }) {
  return (
    <Suspense fallback={<QuerySeed hold>{children}</QuerySeed>}>
      <QuerySeed seeds={seeds}>{children}</QuerySeed>
    </Suspense>
  );
}

export const useSeed = (key: string | null): Promise<unknown> | undefined => {
  const { seeds } = useContext(SeedContext);
  return key ? seeds[key] : undefined;
};

export const useSeedHold = (): boolean => useContext(SeedContext).hold;
