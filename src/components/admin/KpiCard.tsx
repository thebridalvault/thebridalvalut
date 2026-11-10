'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

export interface KpiCardProps {
  label: string;
  value?: ReactNode;
  /** One line of context under the value. */
  detail?: ReactNode;
  icon: ReactNode;
  /** Opens the filtered list behind the number. */
  href?: string;
  /** Marks a number that needs action (icon + text, never colour alone). */
  attention?: string;
  loading?: boolean;
}

/** Stat tile: label, value (proportional figures), context line. The whole card is one link. */
export function KpiCard({ label, value, detail, icon, href, attention, loading }: KpiCardProps) {
  return (
    <Card interactive={Boolean(href) && !loading} padding="sm" className="flex min-h-32 flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-fg-secondary">
          {href && !loading ? (
            <Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-lg after:content-['']">
              {label}
            </Link>
          ) : (
            label
          )}
        </p>
        <span aria-hidden="true" className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-md [&_svg]:size-4', attention ? 'bg-danger-subtle text-danger' : 'bg-surface-muted text-fg-secondary')}>
          {icon}
        </span>
      </div>
      {loading ? (
        <>
          <Skeleton className="h-8 w-24" />
          <Skeleton shape="text" className="w-32" />
        </>
      ) : (
        <>
          <p className="break-words text-2xl font-semibold leading-none text-fg sm:text-3xl">{value}</p>
          <div className="mt-auto flex items-center justify-between gap-2 text-sm">
            {attention ? (
              <span className="inline-flex items-center gap-1 font-medium text-danger-text">
                <AlertTriangle className="size-3.5" aria-hidden="true" />
                {attention}
              </span>
            ) : (
              <span className="text-fg-subtle">{detail}</span>
            )}
            {href && <ArrowRight className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />}
          </div>
        </>
      )}
    </Card>
  );
}
