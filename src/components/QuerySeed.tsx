'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

/*
 * First data sent with the page (docs/performance). A page's server component starts the reads its
 * screen makes first (src/server/page-data.ts) and passes the promises here, keyed by the same
 * cache keys the screen uses. useQuery reads a seed only when the cache has nothing for its key:
 * the screen then renders with data in the server's HTML instead of a skeleton followed by a
 * request. A seed that resolves to null (the read failed) is ignored and the screen asks itself.
 */

export type Seeds = Record<string, Promise<unknown> | undefined>;

const SeedContext = createContext<Seeds>({});

export function QuerySeed({ seeds, children }: { seeds: Seeds; children: ReactNode }) {
  const parent = useContext(SeedContext);
  const value = useMemo(() => ({ ...parent, ...seeds }), [parent, seeds]);
  return <SeedContext.Provider value={value}>{children}</SeedContext.Provider>;
}

export const useSeed = (key: string | null): Promise<unknown> | undefined => {
  const seeds = useContext(SeedContext);
  return key ? seeds[key] : undefined;
};
