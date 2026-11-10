'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CalendarCheck, Check, PencilLine, Sparkles, X, type LucideIcon } from 'lucide-react';
import { BOOKING_STATUS_LABEL, type BookingStatus } from '@/lib/booking-status';
import { cn } from '@/lib/cn';
import { overlay } from '@/lib/motion';

export interface StatusPillProps {
  status: BookingStatus;
  size?: 'sm' | 'md';
  className?: string;
}

/*
 * One variant per booking status (colour-system.md "Booking status"): tokenised colours,
 * an icon and a label, plus the extra cue the doc gives draft (dashed border) and
 * cancelled (struck-through label). Never colour alone.
 */
export const STATUS_META: Record<BookingStatus, { icon: LucideIcon; className: string; labelClass?: string }> = {
  draft: { icon: PencilLine, className: 'border border-dashed border-status-draft-fg bg-status-draft-bg text-status-draft-fg' },
  reserved: { icon: CalendarCheck, className: 'bg-status-reserved-bg text-status-reserved-fg' },
  picked_up: { icon: ArrowUpRight, className: 'bg-status-pickedup-bg text-status-pickedup-fg' },
  returned: { icon: Sparkles, className: 'bg-status-returned-bg text-status-returned-fg' },
  completed: { icon: Check, className: 'bg-status-completed-bg text-status-completed-fg' },
  cancelled: { icon: X, className: 'bg-status-cancelled-bg text-status-cancelled-fg', labelClass: 'line-through' },
};

export function StatusPill({ status, size = 'md', className }: StatusPillProps) {
  const { icon: Icon, className: tone, labelClass } = STATUS_META[status];
  return (
    <span className={cn('inline-grid', className)}>
      {/* Crossfade when the status changes (opacity only, so reduced motion keeps it). */}
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={status}
          variants={overlay}
          initial="hidden"
          animate="show"
          exit="exit"
          className={cn(
            'col-start-1 row-start-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium',
            size === 'sm' ? 'h-6 px-2 text-xs [&_svg]:size-3.5' : 'h-7 px-3 text-sm [&_svg]:size-4',
            tone
          )}
        >
          <Icon aria-hidden="true" />
          <span className={labelClass}>{BOOKING_STATUS_LABEL[status]}</span>
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
