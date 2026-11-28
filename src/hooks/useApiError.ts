'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { invalidate } from '@/hooks/useQuery';
import { describeError } from '@/services/errors';

/**
 * The shared way to report a failed action (go-live, D-372): a toast worded by describeError().
 * A 409 conflict gets a Reload action that refetches the screen's queries (`reloadPrefix`, e.g.
 * 'bookings:') and the server components; a 429 says how long to wait. 401 / step-up / password
 * change are already handled app-wide by http.ts, and a 403 on a write by ForbiddenNotice, so
 * those come back false (nothing shown) and the caller just stops.
 */
export function useApiError() {
  const { toast } = useToast();
  const router = useRouter();
  return useCallback(
    (e: unknown, { reloadPrefix }: { reloadPrefix?: string } = {}): boolean => {
      const code = (e as { code?: string } | null)?.code;
      if (code === 'UNAUTHENTICATED' || code === 'STEP_UP_REQUIRED' || code === 'PASSWORD_CHANGE_REQUIRED' || code === 'FORBIDDEN') return false;
      const { title, message, reload } = describeError(e);
      toast({
        tone: 'error',
        title,
        description: message,
        ...(reload
          ? {
              action: {
                label: 'Reload',
                onClick: () => {
                  if (reloadPrefix) void invalidate(reloadPrefix);
                  router.refresh();
                },
              },
            }
          : {}),
      });
      return true;
    },
    [toast, router]
  );
}
