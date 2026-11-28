import type { Metadata } from 'next';
import { ReloadButton } from '@/components/shells/ReloadButton';
import { SystemPage } from '@/components/shells/SystemPage';

export const metadata: Metadata = { title: 'Down for maintenance', robots: { index: false } };

/* E-MNT (D-214): every page shows this while MAINTENANCE_MODE=1 (proxy.ts answers 503 + Retry-After). */
export default function MaintenancePage() {
  return (
    <SystemPage
      eyebrow="Scheduled maintenance"
      title="We’ll be back shortly"
      description="The Bridal Vault is being updated. The register, bookings and kiosk return in a few minutes. Bookings and payments already saved are safe."
      actions={<ReloadButton>Check again</ReloadButton>}
    />
  );
}
