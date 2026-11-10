'use client';

import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react';

const noSubscribe = () => () => {};

export type LazyComponent<P> = ComponentType<P> & {
  /** Starts downloading the code (on hover, on mount of a parent…). Safe to call repeatedly. */
  preload: () => Promise<ComponentType<P>>;
};

/**
 * Code-splits a client component without Suspense (D-94). next/dynamic and React.lazy suspend,
 * and React 19 keeps a Suspense fallback up for at least ~300 ms, even when the chunk is
 * already in memory. This renders the component on the first client frame once its code is
 * loaded (or preloaded), and shows `Fallback` only while it really isn't. During hydration it
 * renders the fallback, matching the server HTML.
 */
export function lazyComponent<P extends object>(load: () => Promise<ComponentType<P>>, Fallback: ComponentType = () => null): LazyComponent<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const preload = () =>
    (pending ??= load().then(
      (c) => (loaded = c),
      (e: unknown) => {
        pending = null; // let a later render retry after a failed download
        throw e;
      }
    ));

  function Lazy(props: P) {
    const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
    // Starts with the cached component, so a client-side navigation renders it synchronously.
    const [Loaded, setLoaded] = useState<ComponentType<P> | null>(() => loaded);
    useEffect(() => {
      if (!Loaded) void preload().then((c) => setLoaded(() => c), () => {});
    }, [Loaded]);
    const Component = hydrated ? Loaded : null;
    return Component ? <Component {...props} /> : <Fallback />;
  }

  return Object.assign(Lazy, { preload });
}
