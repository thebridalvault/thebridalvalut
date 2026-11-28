'use client';

import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';

/** Reloads the current URL: the offline and maintenance pages stand in for the page that was asked for. */
export function ReloadButton({ children = 'Try again' }: { children?: string }) {
  return (
    <Button variant="dark" leftIcon={<RotateCw className="size-4" />} onClick={() => window.location.reload()}>
      {children}
    </Button>
  );
}
