import type { Transition, Variants } from 'framer-motion';

/*
 * Single source of truth for motion. Rules (see docs/design/motion-system.md):
 * animate transform and opacity only, keep UI feedback under 300ms,
 * and let <MotionProvider> (reducedMotion="user") strip movement for people who ask.
 */

export const duration = { instant: 0.08, fast: 0.15, base: 0.25, slow: 0.4 } as const;

export const ease = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 32, mass: 0.7 },
  soft: { type: 'spring', stiffness: 300, damping: 30 },
  bouncy: { type: 'spring', stiffness: 420, damping: 18 },
} satisfies Record<string, Transition>;

/*
 * Shadows share one structure (two layers) so Framer Motion can interpolate between them.
 */
export const shadow = {
  none: '0 0 0 0 rgba(10,10,10,0), 0 0 0 0 rgba(10,10,10,0)',
  rest: '0 1px 2px 0 rgba(10,10,10,0.10), 0 0 0 0 rgba(10,10,10,0)',
  hover: '0 1px 2px 0 rgba(10,10,10,0.10), 0 8px 20px -4px rgba(10,10,10,0.28)',
  lift: '0 1px 2px 0 rgba(10,10,10,0.08), 0 16px 32px -8px rgba(10,10,10,0.24)',
  cherryRest: '0 1px 2px 0 rgba(10,10,10,0.12), 0 0 0 0 rgba(196,20,63,0)',
  cherryHover: '0 1px 2px 0 rgba(10,10,10,0.12), 0 10px 24px -6px rgba(196,20,63,0.55)',
} as const;

/* Entrances */
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: duration.base, ease: ease.out } },
};

export const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
};

export const pageTransition: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: duration.fast } },
};

/* Overlays */
export const overlay: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: duration.fast } },
  exit: { opacity: 0, transition: { duration: duration.fast } },
};

export const modal: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 8 },
  show: { opacity: 1, scale: 1, y: 0, transition: spring.soft },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: duration.fast } },
};

export const drawerRight: Variants = {
  hidden: { x: '100%' },
  show: { x: 0, transition: { type: 'spring', stiffness: 380, damping: 38 } },
  exit: { x: '100%', transition: { duration: duration.base, ease: ease.inOut } },
};

export const toast: Variants = {
  hidden: { opacity: 0, y: -12, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: spring.snappy },
  exit: { opacity: 0, x: 24, transition: { duration: duration.fast } },
};

/* Cards, kiosk and POS */
export const cardHover: Variants = {
  rest: { y: 0, boxShadow: shadow.rest },
  hover: { y: -4, boxShadow: shadow.lift, transition: spring.snappy },
  tap: { scale: 0.985, transition: { duration: duration.instant } },
};

export const imageZoom: Variants = {
  rest: { scale: 1 },
  hover: { scale: 1.05, transition: { duration: 0.6, ease: ease.out } },
};

export const cartLine: Variants = {
  hidden: { opacity: 0, height: 0 },
  show: { opacity: 1, height: 'auto', transition: { duration: duration.base, ease: ease.out } },
  exit: { opacity: 0, height: 0, x: -24, transition: { duration: duration.fast } },
};

export const heartPop: Variants = {
  rest: { scale: 1 },
  tap: { scale: [1, 1.35, 1], transition: { duration: 0.35, ease: ease.out } },
};

/* Feedback: use with animate={...} when an error or conflict appears */
export const shake = { x: [0, -6, 6, -4, 4, 0], transition: { duration: 0.4 } };

/* Added in Phase 2 (DECISIONS D-37): mirror of drawerRight for the admin mobile nav. Same values. */
export const drawerLeft: Variants = {
  hidden: { x: '-100%' },
  show: { x: 0, transition: { type: 'spring', stiffness: 380, damping: 38 } },
  exit: { x: '-100%', transition: { duration: duration.base, ease: ease.inOut } },
};
