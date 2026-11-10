import type { Config } from 'tailwindcss';

const v = (name: string) => `var(--${name})`;

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: {
          DEFAULT: v('surface'),
          muted: v('surface-muted'),
          sunken: v('surface-sunken'),
          hover: v('surface-hover'),
          disabled: v('surface-disabled'),
        },
        line: { DEFAULT: v('border'), strong: v('border-strong') },
        fg: {
          DEFAULT: v('text'),
          secondary: v('text-secondary'),
          subtle: v('text-subtle'),
          placeholder: v('text-placeholder'),
          disabled: v('text-disabled'),
        },
        primary: {
          DEFAULT: v('cherry'),
          hover: v('cherry-hover'),
          active: v('cherry-active'),
          subtle: v('cherry-subtle'),
          'subtle-hover': v('cherry-subtle-hover'),
          text: v('cherry-text'),
          'on-dark': v('cherry-on-dark'),
        },
        ink: {
          DEFAULT: v('ink'),
          hover: v('ink-hover'),
          active: v('ink-active'),
          raised: v('ink-raised'),
          muted: v('on-ink-muted'),
        },
        success: { DEFAULT: v('success'), text: v('success-text'), subtle: v('success-subtle') },
        warning: { DEFAULT: v('warning'), text: v('warning-text'), subtle: v('warning-subtle') },
        danger: { DEFAULT: v('danger'), text: v('danger-text'), subtle: v('danger-subtle') },
        info: { DEFAULT: v('info'), text: v('info-text'), subtle: v('info-subtle') },
        status: {
          'draft-fg': v('status-draft-fg'), 'draft-bg': v('status-draft-bg'),
          'reserved-fg': v('status-reserved-fg'), 'reserved-bg': v('status-reserved-bg'),
          'pickedup-fg': v('status-pickedup-fg'), 'pickedup-bg': v('status-pickedup-bg'),
          'returned-fg': v('status-returned-fg'), 'returned-bg': v('status-returned-bg'),
          'completed-fg': v('status-completed-fg'), 'completed-bg': v('status-completed-bg'),
          'cancelled-fg': v('status-cancelled-fg'), 'cancelled-bg': v('status-cancelled-bg'),
        },
        cal: {
          'available-bg': v('cal-available-bg'), 'available-fg': v('cal-available-fg'),
          'booked-bg': v('cal-booked-bg'), 'booked-fg': v('cal-booked-fg'),
          'cleaning-bg': v('cal-cleaning-bg'), 'cleaning-fg': v('cal-cleaning-fg'),
          'selected-bg': v('cal-selected-bg'), 'selected-fg': v('cal-selected-fg'),
        },
      },
      borderRadius: {
        sm: v('radius-sm'),
        md: v('radius-md'),
        lg: v('radius-lg'),
        xl: v('radius-xl'),
      },
      boxShadow: { sm: v('shadow-sm'), md: v('shadow-md'), lg: v('shadow-lg') },
      fontFamily: {
        display: ['var(--font-display)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      /* Additions for Phase 2 (non-colour tokens live in src/styles/foundation.css). */
      outlineColor: { focus: v('focus-ring') },
      ringColor: { focus: v('focus-ring') },
      fontSize: {
        'display-sm': [v('text-display-sm'), { lineHeight: v('leading-display-sm'), letterSpacing: v('tracking-display') }],
        'display-md': [v('text-display-md'), { lineHeight: v('leading-display-md'), letterSpacing: v('tracking-display') }],
        'display-lg': [v('text-display-lg'), { lineHeight: v('leading-display-lg'), letterSpacing: v('tracking-display') }],
        'display-xl': [v('text-display-xl'), { lineHeight: v('leading-display-xl'), letterSpacing: v('tracking-display') }],
      },
      letterSpacing: { eyebrow: v('tracking-eyebrow') },
      spacing: {
        control: v('control-h'),
        target: v('target-min'),
        row: v('row-h'),
        'field-gap': v('field-gap'),
        section: v('section-gap'),
        sidebar: v('sidebar-w'),
        'sidebar-collapsed': v('sidebar-w-collapsed'),
        topbar: v('topbar-h'),
        posbar: v('posbar-h'),
        drawer: v('drawer-w'),
      },
      maxWidth: {
        content: v('content-max'),
        'modal-sm': v('modal-w-sm'),
        'modal-md': v('modal-w-md'),
        'modal-lg': v('modal-w-lg'),
      },
      zIndex: {
        sticky: v('z-sticky'),
        nav: v('z-nav'),
        overlay: v('z-overlay'),
        modal: v('z-modal'),
        toast: v('z-toast'),
      },
      transitionDuration: { fast: v('dur-fast'), base: v('dur-base'), slow: v('dur-slow') },
      transitionTimingFunction: { out: v('ease-out') },
    },
  },
  plugins: [],
};

export default config;
