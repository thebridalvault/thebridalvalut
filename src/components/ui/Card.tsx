'use client';

import type { HTMLAttributes, ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { cardHover } from '@/lib/motion';

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'> {
  /**
   * Lifts on hover and presses on tap. Put a single link or button inside (stretched with
   * `after:absolute after:inset-0`) so the card stays one keyboard stop with a real role.
   */
  interactive?: boolean;
  tone?: 'default' | 'muted' | 'dark';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: ReactNode;
}

const toneClass = {
  default: 'border border-line bg-surface text-fg',
  muted: 'bg-surface-muted text-fg',
  dark: 'on-dark bg-ink text-white',
} as const;

const padClass = { none: '', sm: 'p-3', md: 'p-5', lg: 'p-8' } as const;

export function Card({ interactive, tone = 'default', padding = 'md', className, children, ...rest }: CardProps) {
  return (
    <motion.div
      variants={interactive ? cardHover : undefined}
      initial={interactive ? 'rest' : undefined}
      whileHover={interactive ? 'hover' : undefined}
      whileTap={interactive ? 'tap' : undefined}
      className={cn(
        'relative rounded-lg',
        toneClass[tone],
        padClass[padding],
        interactive && 'cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus',
        className
      )}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function CardHeader({ eyebrow, title, actions }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        {eyebrow && <p className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">{eyebrow}</p>}
        <h2 className="font-display text-display-sm font-medium">{title}</h2>
      </div>
      {actions}
    </div>
  );
}
