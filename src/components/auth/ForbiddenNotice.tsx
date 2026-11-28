'use client';

import { useEffect } from 'react';
import { useToast } from '@/components/ui/Toast';
import { FORBIDDEN_EVENT } from '@/services/http';

/**
 * Mounted once per shell beside StepUpDialog: a write the server refuses with 403 FORBIDDEN
 * (a role changed mid-session, a hidden button reached by keyboard) gets one permission message,
 * whichever screen sent it. Refused reads show the screen's own 403 panel instead.
 */
export function ForbiddenNotice() {
  const { toast } = useToast();
  useEffect(() => {
    const onForbidden = () => toast({ tone: 'error', title: 'Not allowed', description: 'You don’t have permission to do that. Ask an admin.' });
    window.addEventListener(FORBIDDEN_EVENT, onForbidden);
    return () => window.removeEventListener(FORBIDDEN_EVENT, onForbidden);
  }, [toast]);
  return null;
}
