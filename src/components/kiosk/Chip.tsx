'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Check, X } from 'lucide-react';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';

export interface ChipProps {
  children: ReactNode;
  selected?: boolean;
  onClick: () => void;
  /** Removable chip (active filter row): shows an X and reads "Remove …". */
  removable?: boolean;
  className?: string;
}

/** Kiosk filter chip, 56px tall. Selected = filled ink with a check, so the state never rests on colour alone. */
export function Chip({ children, selected = false, onClick, removable, className }: ChipProps) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-pressed={removable ? undefined : selected}
      whileTap={{ scale: 0.96 }}
      transition={spring.snappy}
      className={cn(
        'inline-flex h-14 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-6 text-base font-medium transition-colors duration-fast',
        selected || removable ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-fg',
        focusRing,
        className
      )}
    >
      {selected && !removable && <Check className="size-5" aria-hidden="true" />}
      {removable && <span className="sr-only">Remove filter: </span>}
      {children}
      {removable && <X className="size-5" aria-hidden="true" />}
    </motion.button>
  );
}
