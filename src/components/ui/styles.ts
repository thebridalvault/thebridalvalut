/* Shared class recipes for form controls so every field looks and focuses the same. */
export const focusRing =
  'outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export const controlBase = [
  'w-full rounded-md border border-line-strong bg-surface text-fg',
  'placeholder:text-fg-placeholder',
  'transition-colors duration-fast ease-out',
  'hover:border-ink',
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-disabled disabled:text-fg-disabled',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:hover:border-danger',
  focusRing,
].join(' ');
