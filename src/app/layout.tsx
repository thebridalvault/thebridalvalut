import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import { MotionProvider } from '@/components/MotionProvider';
import { SessionProvider } from '@/components/auth/SessionProvider';
import { DataProvider } from '@/components/DataProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { pageSession } from '@/server/page-auth';
import './globals.css';

const display = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'The Bridal Vault', template: '%s · The Bridal Vault' },
  description: 'Point of sale, inventory and rentals for The Bridal Vault.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

// Every page renders per request so Next can stamp the proxy's CSP nonce on its scripts (D-260).
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Signed-in areas: the session the layout checks anyway, so the client starts with it (docs/performance).
  const session = await pageSession();
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        <MotionProvider>
          <SessionProvider initial={session}>
            <DataProvider>
              <ToastProvider>
                {children}
              </ToastProvider>
            </DataProvider>
          </SessionProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
