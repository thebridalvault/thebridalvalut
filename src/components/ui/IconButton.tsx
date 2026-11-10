'use client';

import { forwardRef, type ReactNode } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { focusRing } from './styles';

export type IconButtonVariant = 'ghost' | 'outline' | 'dark' | 'primary' | 'subtle';
export type IconButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface IconButtonProps extends Omit<HTMLMotionProps<'button'>, 'children' | 'whileTap' | 'whileHover'> {
  /** Accessible name. Required: an icon alone is not a label. Also used as the tooltip. */
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  /** Show as pressed/selected (sets aria-pressed). */
  pressed?: boolean;
  /** Tooltip shown instead of the label while disabled (colour-system.md rule 6). */
  disabledReason?: string;
  /** `dark` adapts the ghost variant for ink surfaces (toasts, sidebar). */
  tone?: 'light' | 'dark';
}

const variantClass: Record<IconButtonVariant, string> = {
  ghost: 'bg-transparent text-fg hover:bg-surface-muted active:bg-surface-sunken',
  outline: 'border border-line-strong bg-surface text-fg hover:border-ink',
  dark: 'bg-ink text-white hover:bg-ink-hover active:bg-ink-active',
  primary: 'bg-primary text-white hover:bg-primary-hover active:bg-primary-active',
  subtle: 'bg-primary-subtle text-primary-text hover:bg-primary-subtle-hover',
};

/* Visual sizes match Button heights. sm draws at 36px but its hit area is extended to 44px. */
const sizeClass: Record<IconButtonSize, string> = {
  sm: 'size-9 [&_svg]:size-4 before:absolute before:-inset-1 before:content-[""]',
  md: 'size-11 [&_svg]:size-5',
  lg: 'size-12 [&_svg]:size-5',
  xl: 'size-14 [&_svg]:size-6',
};

/* D-173: on the kiosk (comfortable density) every size is at least 56px, so shared dialogs and pickers qualify. */
const comfortable = '[[data-density=comfortable]_&]:size-14';

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', size = 'md', pressed, disabledReason, tone = 'light', className, type = 'button', disabled, ...rest },
  ref
) {
  return (
    <motion.button
      ref={ref}
      type={type}
      aria-label={label}
      title={disabled && disabledReason ? `${label}: ${disabledReason}` : label}
      aria-pressed={pressed}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.92 }}
      transition={spring.snappy}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-fast',
        'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-surface-disabled disabled:text-fg-disabled',
        focusRing,
        variantClass[variant],
        tone === 'dark' && variant === 'ghost' && 'text-white hover:bg-ink-hover active:bg-ink-active',
        sizeClass[size],
        comfortable,
        pressed && variant === 'ghost' && 'bg-surface-sunken',
        className
      )}
      {...rest}
    >
      <span className="inline-flex" aria-hidden="true">
        {icon}
      </span>
    </motion.button>
  );
});
