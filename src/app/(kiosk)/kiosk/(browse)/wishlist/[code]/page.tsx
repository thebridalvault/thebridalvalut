import type { Metadata } from 'next';
import { Handoff } from '@/components/kiosk/Handoff';

export const metadata: Metadata = { title: 'Your wishlist code' };

/* K-06 */
export default async function KioskHandoffPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <Handoff code={code} />;
}
