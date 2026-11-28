import type { ReactNode } from 'react';
import { Brand } from './Brand';

export interface SystemPageProps {
  /** Small line above the title, e.g. "Error 404". */
  eyebrow: string;
  title: ReactNode;
  description: ReactNode;
  /** Buttons (ButtonLink / Button), first one is the way forward. */
  actions?: ReactNode;
  /** A support reference shown under the actions (an error digest). */
  reference?: string;
}

/**
 * The full-page system screens (D-214): not found, error (500), offline, maintenance.
 * Same calm layout everywhere: wordmark, one serif heading, what happened, a way forward.
 * Server-safe (no hooks), so not-found and the static pages render without client JS.
 */
export function SystemPage({ eyebrow, title, description, actions, reference }: SystemPageProps) {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-10 bg-bg px-4 py-12 text-center sm:px-6">
      <Brand size="lg" />
      <div className="flex max-w-md flex-col items-center gap-4">
        <span aria-hidden="true" className="h-px w-12 bg-primary" />
        <p className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">{eyebrow}</p>
        <h1 className="font-display text-display-lg font-medium text-fg">{title}</h1>
        <div className="text-base text-fg-secondary">{description}</div>
      </div>
      {actions && <div className="flex flex-wrap items-center justify-center gap-3">{actions}</div>}
      {reference && <p className="text-xs text-fg-subtle tabular">Reference: {reference}</p>}
    </main>
  );
}
