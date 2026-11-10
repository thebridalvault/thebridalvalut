'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './IconButton';

export interface PagerProps {
  /** Accessible name of the list being paged, e.g. "Staff". */
  label: string;
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

/** "Showing 1–10 of 24" plus previous/next. Shared by DataTable and custom lists. */
export function Pager({ label, page, pageSize, total, onPageChange }: PagerProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-secondary">
      <p aria-live="polite" className="tabular">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-1">
        <IconButton label="Previous page" icon={<ChevronLeft />} variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)} />
        <span className="min-w-20 text-center tabular">
          Page {page} of {pageCount}
        </span>
        <IconButton label="Next page" icon={<ChevronRight />} variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} />
      </div>
    </nav>
  );
}
