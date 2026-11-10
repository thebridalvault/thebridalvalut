'use client';

import { usePathname, useRouter } from 'next/navigation';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useSession } from './SessionProvider';

/** Blocks the screen when the session ends underneath someone. Mounted by the Admin and POS shells. */
export function SessionExpiredModal({ actionVariant = 'primary' }: { actionVariant?: 'primary' | 'dark' }) {
  const { expired } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  function signInAgain() {
    const next = pathname + window.location.search.replace(/([?&])state=session-expired&?/, '$1').replace(/[?&]$/, '');
    router.push(`/login?next=${encodeURIComponent(next)}&reason=session-expired`);
  }

  return (
    <Modal
      open={expired}
      onOpenChange={() => {}}
      dismissible={false}
      size="sm"
      title="Your session has ended"
      description="For security, you’re signed out after a while. Sign in again to carry on where you left off."
      footer={
        <Button variant={actionVariant} leftIcon={<LogIn className="size-4" />} onClick={signInAgain}>
          Sign in again
        </Button>
      }
    />
  );
}
