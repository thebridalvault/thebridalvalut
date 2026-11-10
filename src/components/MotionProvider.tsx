'use client';

import type { ReactNode } from 'react';
import { MotionConfig } from 'framer-motion';
import { spring } from '@/lib/motion';

/**
 * Wrap the root layout. reducedMotion="user" removes transform and layout
 * animation for people with "reduce motion" enabled; colour and opacity changes remain.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={spring.soft}>
      {children}
    </MotionConfig>
  );
}
