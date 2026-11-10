import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import { MotionProvider } from '@/components/MotionProvider';
import { SessionProvider } from '@/components/auth/SessionProvider';
import { DevTools } from '@/components/dev/DevTools';
import { DataProvider } from '@/components/DataProvider';
import { AUTH_MODE } from '@/lib/auth';
import { ToastProvider } from '@/components/ui/Toast';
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        <MotionProvider>
          <SessionProvider>
            <DataProvider>
              <ToastProvider>
                {children}
                {process.env.NODE_ENV !== 'production' && AUTH_MODE === 'mock' && <DevTools />}
              </ToastProvider>
            </DataProvider>
          </SessionProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
