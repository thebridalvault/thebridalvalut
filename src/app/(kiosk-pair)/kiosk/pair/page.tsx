import type { Metadata } from 'next';
import { PairingForm } from '@/components/kiosk/PairingForm';
import { Brand } from '@/components/shells/Brand';

export const metadata: Metadata = { title: 'Pair this kiosk' };

/* K-01: an unpaired or revoked tablet lands here (proxy, kiosk layout, DEVICE_REVOKED). */
export default function KioskPairPage() {
  return (
    <main id="main" className="safe-area flex flex-1 flex-col items-center justify-center gap-8 bg-bg px-6 py-10 md:px-16">
      <Brand size="lg" />
      <div className="flex max-w-xl flex-col items-center gap-3 text-center">
        <h1 className="font-display text-display-md font-medium text-fg">Pair this kiosk</h1>
        <p className="text-lg text-fg-secondary">An admin opens Kiosk devices in Admin, chooses Add kiosk, and reads out the 8-digit code. Enter it here within 10 minutes.</p>
      </div>
      <PairingForm />
    </main>
  );
}
