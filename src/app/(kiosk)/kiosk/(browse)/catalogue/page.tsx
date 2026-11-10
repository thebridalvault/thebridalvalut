import type { Metadata } from 'next';
import { Catalogue } from '@/components/kiosk/Catalogue';

export const metadata: Metadata = { title: 'Catalogue' };

/* K-03 (K-04 opens over it). */
export default function KioskCataloguePage() {
  return <Catalogue />;
}
