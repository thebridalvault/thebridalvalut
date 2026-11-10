import type { ReactNode } from 'react';
import { WishlistButton } from '@/components/kiosk/WishlistButton';
import { KioskBrowseFrame } from '@/components/shells/KioskShell';

// Catalogue and handoff (K-03, K-06). The product detail and wishlist open over them (D-176).
export default function KioskBrowseLayout({ children }: { children: ReactNode }) {
  return <KioskBrowseFrame actions={<WishlistButton />}>{children}</KioskBrowseFrame>;
}
