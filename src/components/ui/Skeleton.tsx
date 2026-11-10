'use client';

import { motion, useReducedMotionConfig } from 'framer-motion';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/motion';

export interface SkeletonProps {
  shape?: 'text' | 'rect' | 'circle';
  /** Number of text lines (shape="text"). The last line is shorter. */
  lines?: number;
  className?: string;
}

/** Decorative placeholder (aria-hidden). Wrap the loading region in role="status" with aria-busy and an aria-label. */
export function Skeleton({ shape = 'rect', lines = 1, className }: SkeletonProps) {
  const reduce = useReducedMotionConfig();
  const pulse = reduce
    ? {}
    : { animate: { opacity: [1, 0.55, 1] }, transition: { duration: duration.slow * 4, repeat: Infinity, ease: 'easeInOut' as const } };

  if (shape === 'text') {
    return (
      <span className={cn('flex flex-col gap-2', className)} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => (
          <motion.span key={i} {...pulse} className={cn('h-3.5 rounded-sm bg-surface-sunken', i === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full')} />
        ))}
      </span>
    );
  }
  return <motion.span {...pulse} aria-hidden="true" className={cn('block bg-surface-sunken', shape === 'circle' ? 'rounded-full' : 'rounded-md', className)} />;
}
