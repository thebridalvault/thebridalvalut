import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="flex scroll-mt-24 flex-col gap-8 border-t border-line pt-10">
      <header className="flex flex-col gap-2">
        <h2 id={`${id}-h`} className="font-display text-display-md font-medium text-fg">
          {title}
        </h2>
        {intro && <p className="max-w-prose text-base text-fg-secondary">{intro}</p>}
      </header>
      {children}
    </section>
  );
}

export function Group({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold uppercase tracking-eyebrow text-fg">{title}</h3>
        {note && <p className="max-w-prose text-sm text-fg-subtle">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** One labelled state of a component. */
export function Specimen({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <figure className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex min-h-16 items-center">{children}</div>
      <figcaption className="text-xs font-medium text-fg-subtle">{label}</figcaption>
    </figure>
  );
}

export function SpecimenGrid({ children, cols = 'auto' }: { children: ReactNode; cols?: 'auto' | '2' | '3' }) {
  return (
    <div
      className={cn(
        'grid gap-x-6 gap-y-4 rounded-lg border border-line bg-surface p-5',
        cols === 'auto' && 'grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]',
        cols === '2' && 'md:grid-cols-2',
        cols === '3' && 'md:grid-cols-3'
      )}
    >
      {children}
    </div>
  );
}

/** Forced focus ring for previews (matches the real :focus-visible ring). */
export const forcedFocus = 'outline outline-2 outline-offset-2 outline-focus';
