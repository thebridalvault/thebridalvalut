import type { Metadata } from 'next';
import { DemoPairButton } from '@/components/kiosk/DemoPairButton';
import { Brand } from '@/components/shells/Brand';

export const metadata: Metadata = { title: 'Pair this kiosk' };

/* K-01 placeholder so the proxy's unpaired-device redirect has somewhere to land. */
export default function KioskPairPage() {
  return (
    <main id="main" className="safe-area flex flex-1 flex-col justify-center gap-6 bg-bg px-6 md:px-16">
      <Brand size="lg" />
      <h1 className="font-display text-display-md font-medium text-fg">Pair this kiosk</h1>
      <p className="max-w-xl text-lg text-fg-secondary">
        This tablet isn’t paired yet. Pairing with a code from Admin › Kiosk devices isn’t built yet. Until then, an admin who is signed in can preview the kiosk.
      </p>
      <DemoPairButton />
      <p className="text-sm font-medium uppercase tracking-eyebrow text-fg-subtle">K-01 · pairing not built yet</p>
    </main>
  );
}
