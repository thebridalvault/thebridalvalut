'use client';

import { forwardRef, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/cn';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Extra content under the message, e.g. a link or button. */
  action?: ReactNode;
  className?: string;
}

const toneMeta = {
  error: { icon: AlertCircle, cls: 'bg-danger-subtle text-danger-text', iconCls: 'text-danger', label: 'Error' },
  warning: { icon: AlertTriangle, cls: 'bg-warning-subtle text-warning-text', iconCls: 'text-warning', label: 'Warning' },
  success: { icon: CheckCircle2, cls: 'bg-success-subtle text-success-text', iconCls: 'text-success', label: 'Success' },
  info: { icon: Info, cls: 'bg-info-subtle text-info-text', iconCls: 'text-info', label: 'Note' },
} as const;

/**
 * Inline message with an icon and text (never colour alone). Error and warning are
 * role="alert" so they are announced when they appear; the ref lets forms move focus here.
 */
export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert({ tone = 'info', title, children, action, className }, ref) {
  const meta = toneMeta[tone];
  const Icon = meta.icon;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-md p-4 text-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus', meta.cls, className)}
    >
      <Icon className={cn('mt-px size-5 shrink-0', meta.iconCls)} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        {title && (
          <p className="font-semibold">
            <span className="sr-only">{meta.label}: </span>
            {title}
          </p>
        )}
        {children && <div>{!title && <span className="sr-only">{meta.label}: </span>}{children}</div>}
        {action && <div className="mt-1">{action}</div>}
      </div>
    </div>
  );
});
