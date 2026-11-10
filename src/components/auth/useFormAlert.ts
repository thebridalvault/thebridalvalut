'use client';

import { useEffect, useRef, useState } from 'react';
import { useAnimationControls } from 'framer-motion';
import { shake } from '@/lib/motion';
import type { AlertTone } from '@/components/ui/Alert';

export interface FormAlertState {
  tone: AlertTone;
  title: string;
  message?: string;
}

/**
 * Form-level message (e.g. "wrong email or password"). When an error appears, focus
 * moves to it (it is role="alert", so it is also announced) and the form shakes.
 */
export function useFormAlert(initial: FormAlertState | null = null) {
  const [alert, setAlert] = useState<FormAlertState | null>(initial);
  const alertRef = useRef<HTMLDivElement>(null);
  const formControls = useAnimationControls();

  useEffect(() => {
    if (!alert || alert.tone !== 'error') return;
    alertRef.current?.focus();
    void formControls.start(shake);
  }, [alert, formControls]);

  return { alert, setAlert, alertRef, formControls };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How long the Button's success tick shows before navigating. */
export const SUCCESS_PAUSE_MS = 700;
