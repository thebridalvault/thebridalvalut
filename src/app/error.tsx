'use client';

import { useEffect } from 'react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { SystemPage } from '@/components/shells/SystemPage';
import { useOnline } from '@/hooks/useOnline';

/*
 * E-500 (D-214): an error a screen didn't handle. Screens handle their own API errors in place
 * (EmptyState tone="error" + Try again); this boundary only catches render crashes and failed
 * chunk loads. Offline at the time → the offline wording, since that's the likely cause.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const online = useOnline();
  useEffect(() => {
    console.error(error);
  }, [error]);

  if (!online) {
    return (
      <SystemPage
        eyebrow="No connection"
        title="You’re offline"
        description="This page needs the network to load. Check the Wi‑Fi, then try again."
        actions={<Button variant="dark" onClick={reset}>Try again</Button>}
      />
    );
  }
  return (
    <SystemPage
      eyebrow="Error 500"
      title="Something went wrong"
      description="This page hit a problem on our side. Try again, or go back to the home page."
      actions={
        <>
          <Button variant="dark" onClick={reset}>Try again</Button>
          <ButtonLink href="/" variant="outline">Go to the home page</ButtonLink>
        </>
      }
      reference={error.digest}
    />
  );
}
