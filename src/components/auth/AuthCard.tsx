'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useEntrance } from '@/hooks/useEntrance';
import { fadeUp, stagger } from '@/lib/motion';

export interface AuthCardProps {
  title: ReactNode;
  description?: ReactNode;
  /** Small icon above the title for status screens (expired link, access denied). */
  icon?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

/** Title block + body + footer for every (auth) screen. Content fades up when reached in the app (not on a full load, useEntrance). */
export function AuthCard({ title, description, icon, children, footer }: AuthCardProps) {
  return (
    <motion.div variants={stagger} initial={useEntrance()} animate="show" className="flex flex-col gap-6">
      <motion.header variants={fadeUp} className="flex flex-col gap-2">
        {icon && (
          <span aria-hidden="true" className="mb-2 inline-flex size-12 items-center justify-center rounded-full bg-surface-muted text-fg [&_svg]:size-6">
            {icon}
          </span>
        )}
        <h1 className="font-display text-display-sm font-medium text-fg sm:text-display-md">{title}</h1>
        {description && <p className="text-base text-fg-secondary">{description}</p>}
      </motion.header>
      {children && <motion.div variants={fadeUp}>{children}</motion.div>}
      {footer && (
        <motion.div variants={fadeUp} className="border-t border-line pt-5 text-sm text-fg-secondary">
          {footer}
        </motion.div>
      )}
    </motion.div>
  );
}

/** Inline text link styled for auth footers. */
export const linkClass =
  'rounded-sm font-medium text-fg underline underline-offset-4 outline-none hover:text-primary-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
