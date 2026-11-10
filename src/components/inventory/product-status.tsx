import type { ReactNode } from 'react';
import { Archive, Ban, CheckCircle2, Wrench } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import type { ProductStatus } from '@/services';

/*
 * Product statuses in the UI (D-108): `archived` reads as "Inactive", so "Deactivate" and
 * "Activate" are the actions. Each badge has an icon, so status never relies on colour.
 */
export const PRODUCT_STATUS: Record<ProductStatus, { label: string; tone: BadgeTone; icon: ReactNode; description: string }> = {
  active: { label: 'Active', tone: 'success', icon: <CheckCircle2 />, description: 'On the POS and kiosk, can be booked and sold.' },
  out_of_service: { label: 'Out of service', tone: 'warning', icon: <Wrench />, description: 'In repair or cleaning. Can’t be booked until it’s activated.' },
  archived: { label: 'Inactive', tone: 'neutral', icon: <Archive />, description: 'Hidden from the POS and kiosk. Existing bookings stay valid.' },
  lost: { label: 'Lost', tone: 'danger', icon: <Ban />, description: 'Marked lost at a return.' },
};

export function ProductStatusBadge({ status, size = 'sm' }: { status: ProductStatus; size?: 'sm' | 'md' }) {
  const s = PRODUCT_STATUS[status];
  return (
    <Badge size={size} tone={s.tone} icon={s.icon}>
      {s.label}
    </Badge>
  );
}
