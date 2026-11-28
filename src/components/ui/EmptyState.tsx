import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** Decorative icon (aria-hidden). */
  icon?: ReactNode;
  /** Usually a Button. */
  action?: ReactNode;
  tone?: 'default' | 'error';
  size?: 'compact' | 'comfortable';
  className?: string;
}

export function EmptyState({ title, description, icon, action, tone = 'default', size = 'compact', className }: EmptyStateProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      data-state={tone === 'error' ? 'error' : 'empty'}
      className={cn('flex flex-col items-center justify-center text-center', size === 'compact' ? 'gap-3 px-6 py-10' : 'gap-5 px-8 py-20', className)}
    >
      {icon && (
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex items-center justify-center rounded-full',
            size === 'compact' ? 'size-12 [&_svg]:size-6' : 'size-16 [&_svg]:size-8',
            tone === 'error' ? 'bg-danger-subtle text-danger' : 'bg-surface-muted text-fg-subtle'
          )}
        >
          {icon}
        </span>
      )}
      <div className="flex max-w-md flex-col gap-1.5">
        <h3 className={cn('font-display font-medium text-fg', size === 'compact' ? 'text-display-sm' : 'text-display-md')}>{title}</h3>
        {description && <p className="text-base text-fg-secondary">{description}</p>}
      </div>
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
