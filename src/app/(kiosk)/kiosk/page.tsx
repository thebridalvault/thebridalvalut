import type { Metadata } from 'next';
import { AttractScreen } from '@/components/kiosk/AttractScreen';

export const metadata: Metadata = { title: 'Welcome' };

/* K-02 attract screen: black, white serif type, cherry accents (colour-system.md). */
export default function KioskWelcomePage() {
  return <AttractScreen />;
}
