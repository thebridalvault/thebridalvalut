import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Stand-in content so each shell can be reviewed before its screens are built. */
export function ShellPlaceholder({ id, title, phase, children, className }: { id: string; title: string; phase: number; children?: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className={cn('flex flex-col gap-4', className)}>
      <p className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">
        {id} · arrives in Phase {phase}
      </p>
      <h1 id={`${id}-title`} className="font-display text-display-md font-medium text-fg">
        {title}
      </h1>
      {children}
    </section>
  );
}
