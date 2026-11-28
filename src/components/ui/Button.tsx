'use client';

import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, type HTMLMotionProps, type Variants } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { duration, ease, shadow, spring } from '@/lib/motion';

export type ButtonVariant = 'primary' | 'dark' | 'outline' | 'ghost' | 'subtle';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl'; // xl = kiosk (56px), lg = POS (48px)

export interface ButtonProps
  extends Omit<
    HTMLMotionProps<'button'>,
    'children' | 'variants' | 'initial' | 'animate' | 'whileHover' | 'whileTap'
  > {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
  success?: boolean;
  successText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  disabledReason?: string;
  /** Design-system preview only: render the hover or tap state without a pointer (DECISIONS D-39). */
  forceState?: 'hover' | 'tap';
  /** False keeps the press feedback but drops the hover lift, for dense POS lists (D-131). */
  lift?: boolean;
  /** Long labels wrap onto more lines and the button grows (min height kept) instead of clipping. */
  wrap?: boolean;
  children: ReactNode;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover active:bg-primary-active',
  dark: 'bg-ink text-white hover:bg-ink-hover active:bg-ink-active',
  outline: 'group border border-ink bg-surface text-fg',
  ghost: 'bg-transparent text-fg hover:bg-surface-muted active:bg-surface-sunken',
  subtle: 'bg-primary-subtle text-primary-text hover:bg-primary-subtle-hover',
};

/* The colour half of the hover state, for forceState (the motion half comes from the variants). */
const forcedHoverClass: Record<ButtonVariant, string> = {
  primary: 'bg-primary-hover',
  dark: 'bg-ink-hover',
  outline: '',
  ghost: 'bg-surface-muted',
  subtle: 'bg-primary-subtle-hover',
};

const sizeClass: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-sm',
  md: 'h-11 px-5 text-[15px]',
  lg: 'h-12 px-6 text-base',
  xl: 'h-14 px-8 text-lg',
};

/* `wrap`: the same sizes as a minimum height, with room above and below a second line. */
const wrapSizeClass: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 py-1.5 text-sm',
  md: 'min-h-11 px-5 py-2 text-[15px]',
  lg: 'min-h-12 px-6 py-2 text-base',
  xl: 'min-h-14 px-5 py-2 text-lg',
};

/* D-173: on the kiosk (comfortable density) every size draws at 56px, so shared dialogs qualify. */
const comfortable = '[[data-density=comfortable]_&]:h-14 [[data-density=comfortable]_&]:px-8 [[data-density=comfortable]_&]:text-lg';
const comfortableWrap = '[[data-density=comfortable]_&]:min-h-14 [[data-density=comfortable]_&]:px-8 [[data-density=comfortable]_&]:text-lg';

/* Lift on hover, press on tap. Primary glows cherry; dark and outline cast a neutral shadow. */
function rootVariants(variant: ButtonVariant, lift = true): Variants {
  const glow = variant === 'primary';
  const flat = variant === 'ghost' || variant === 'subtle' || !lift;
  const rest = flat ? shadow.none : glow ? shadow.cherryRest : shadow.rest;
  const hover = flat ? shadow.none : glow ? shadow.cherryHover : shadow.hover;
  return {
    rest: { y: 0, scale: 1, boxShadow: rest },
    hover: { y: flat ? 0 : -1, scale: lift ? 1.02 : 1, boxShadow: hover },
    tap: { y: 0, scale: 0.97, boxShadow: rest },
  };
}

const arrowNudge: Variants = { rest: { x: 0 }, hover: { x: 4 } };
const iconPop: Variants = { rest: { scale: 1 }, hover: { scale: 1.12 } };
const wipe: Variants = { rest: { scaleX: 0 }, hover: { scaleX: 1 } };

const swap = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: duration.fast, ease: ease.out } },
  exit: { opacity: 0, y: -6, transition: { duration: duration.instant } },
};

function DrawnCheck() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <motion.path
        d="M5 12.5l4.5 4.5L19 7.5"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.35, ease: ease.out }}
      />
    </svg>
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    loadingText,
    success = false,
    successText = 'Done',
    leftIcon,
    rightIcon,
    fullWidth,
    disabled,
    disabledReason,
    forceState,
    lift = true,
    wrap = false,
    className,
    type = 'button',
    children,
    ...rest
  },
  ref
) {
  const inactive = disabled || loading;
  const isOutline = variant === 'outline';

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={inactive}
      title={disabled ? disabledReason : undefined}
      aria-busy={loading || undefined}
      variants={rootVariants(variant, lift)}
      initial="rest"
      animate={inactive ? 'rest' : (forceState ?? 'rest')}
      whileHover={inactive ? undefined : 'hover'}
      whileTap={inactive ? undefined : 'tap'}
      transition={spring.snappy}
      className={cn(
        'relative isolate inline-flex select-none items-center justify-center gap-2 overflow-hidden rounded-md font-medium',
        wrap ? 'whitespace-normal text-center leading-snug' : 'whitespace-nowrap',
        'transition-colors duration-200',
        'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]',
        'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-surface-disabled disabled:text-fg-disabled',
        variantClass[variant],
        wrap ? wrapSizeClass[size] : sizeClass[size],
        wrap ? comfortableWrap : comfortable,
        forceState && !inactive && forcedHoverClass[variant],
        fullWidth && 'w-full',
        className
      )}
      {...rest}
    >
      {isOutline && !inactive && (
        <motion.span
          aria-hidden="true"
          variants={wipe}
          transition={{ duration: 0.28, ease: ease.out }}
          className="absolute inset-0 -z-10 origin-left bg-ink"
        />
      )}

      <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.span key="loading" {...swap} className={cn('inline-flex items-center gap-2', wrap && 'min-w-0 flex-wrap justify-center')}>
            <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="inline-flex">
              <Loader2 className="size-4" aria-hidden="true" />
            </motion.span>
            {loadingText ?? children}
          </motion.span>
        ) : success ? (
          <motion.span key="success" {...swap} className="inline-flex items-center gap-2">
            <DrawnCheck />
            {successText}
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            {...swap}
            className={cn('inline-flex items-center gap-2', wrap && 'min-w-0 flex-wrap justify-center gap-y-0', isOutline && !inactive && 'transition-colors duration-[280ms] group-hover:text-white', isOutline && forceState && !inactive && 'text-white')}
          >
            {leftIcon && (
              <motion.span variants={iconPop} transition={spring.snappy} className="inline-flex" aria-hidden="true">
                {leftIcon}
              </motion.span>
            )}
            {children}
            {rightIcon && (
              <motion.span variants={arrowNudge} transition={spring.snappy} className="inline-flex" aria-hidden="true">
                {rightIcon}
              </motion.span>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
});

/* Added in Phase 3 (D-110): the same look and motion as Button, rendered as a Next.js link for navigation. */
const MotionLink = motion.create(Link);

export interface ButtonLinkProps extends Omit<ComponentProps<typeof Link>, 'children' | 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd' | 'ref'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  children: ReactNode;
}

export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { variant = 'primary', size = 'md', leftIcon, rightIcon, fullWidth, className, children, ...rest },
  ref
) {
  const isOutline = variant === 'outline';
  return (
    <MotionLink
      ref={ref}
      variants={rootVariants(variant)}
      initial="rest"
      animate="rest"
      whileHover="hover"
      whileTap="tap"
      transition={spring.snappy}
      className={cn(
        'relative isolate inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-md font-medium',
        'transition-colors duration-200',
        'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]',
        variantClass[variant],
        sizeClass[size],
        comfortable,
        fullWidth && 'w-full',
        className
      )}
      {...rest}
    >
      {isOutline && <motion.span aria-hidden="true" variants={wipe} transition={{ duration: 0.28, ease: ease.out }} className="absolute inset-0 -z-10 origin-left bg-ink" />}
      <span className={cn('inline-flex items-center gap-2', isOutline && 'transition-colors duration-[280ms] group-hover:text-white')}>
        {leftIcon && (
          <motion.span variants={iconPop} transition={spring.snappy} className="inline-flex" aria-hidden="true">
            {leftIcon}
          </motion.span>
        )}
        {children}
        {rightIcon && (
          <motion.span variants={arrowNudge} transition={spring.snappy} className="inline-flex" aria-hidden="true">
            {rightIcon}
          </motion.span>
        )}
      </span>
    </MotionLink>
  );
});
