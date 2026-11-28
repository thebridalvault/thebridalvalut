import type { Metadata } from 'next';
import { ReloadButton } from '@/components/shells/ReloadButton';
import { SystemPage } from '@/components/shells/SystemPage';

export const metadata: Metadata = { title: 'Offline' };

/*
 * E-OFF (D-214): the page a load falls back to with no network. Static, so a service worker
 * (kiosk, not built yet) can cache it as the navigation fallback. Screens that are already open
 * keep working with the OfflineBanner instead (E11).
 */
export default function OfflinePage() {
  return (
    <SystemPage
      eyebrow="No connection"
      title="You’re offline"
      description="The Bridal Vault needs the network to load this page. Check the Wi‑Fi or cable, then try again. Nothing you already saved is lost."
      actions={<ReloadButton />}
    />
  );
}
