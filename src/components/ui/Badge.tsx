'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { overlay } from '@/lib/motion';

export type BadgeTone = 'neutral' | 'primary' | 'dark' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
  /** Leading icon. Use one whenever the tone carries meaning, so colour is not the only signal. */
  icon?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

const toneClass: Record<BadgeTone, string> = {
  neutral: 'bg-surface-sunken text-fg-secondary',
  primary: 'bg-primary-subtle text-primary-text',
  dark: 'bg-ink text-white',
  success: 'bg-success-subtle text-success-text',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
  info: 'bg-info-subtle text-info-text',
};

export function Badge({ children, tone = 'neutral', icon, size = 'md', className }: BadgeProps) {
  return (
    <motion.span
      variants={overlay}
      initial="hidden"
      animate="show"
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full font-medium tabular',
        size === 'sm' ? 'h-5 px-2 text-xs' : 'h-6 px-2.5 text-sm',
        '[&_svg]:size-3.5 [&_svg]:shrink-0',
        toneClass[tone],
        className
      )}
    >
      {icon && <span className="inline-flex" aria-hidden="true">{icon}</span>}
      {children}
    </motion.span>
  );
}
