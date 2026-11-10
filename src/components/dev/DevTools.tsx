'use client';

import dynamic from 'next/dynamic';

/* Dev-only: loaded as its own chunk, so the switcher and the mock modules it imports never sit in page bundles. */
const DevStateSwitcher = dynamic(() => import('./DevStateSwitcher').then((m) => m.DevStateSwitcher), { ssr: false });

export function DevTools() {
  return <DevStateSwitcher />;
}
