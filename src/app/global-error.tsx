'use client';

import { useEffect } from 'react';
import { SystemPage } from '@/components/shells/SystemPage';
import './globals.css';

/*
 * E-500 when the root layout itself fails (D-214). It replaces the whole document, so no
 * providers: a plain link reloads the app from the top instead of a client-side reset.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <SystemPage
          eyebrow="Error 500"
          title="Something went wrong"
          description="The app couldn’t start. Reload to try again; if it keeps happening, tell the store owner."
          actions={
            // A full document load on purpose: the client router is part of what failed.
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a href="/" className="inline-flex h-11 items-center rounded-md bg-ink px-5 text-sm font-medium text-white outline-none hover:bg-ink-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
              Reload the app
            </a>
          }
          reference={error.digest}
        />
      </body>
    </html>
  );
}
