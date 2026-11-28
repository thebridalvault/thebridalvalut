'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, Inbox, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { fadeUp, stagger } from '@/lib/motion';

/* Rows that fade in one after another; later rows appear with the last of them, so the cascade stays under 0.6 s. */
const STAGGER_ROWS = 8;
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { Pager } from './Pager';
import { Skeleton } from './Skeleton';
import { focusRing } from './styles';

export type SortDirection = 'asc' | 'desc';
export interface SortState {
  columnId: string;
  direction: SortDirection;
}

export interface DataTableColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable (client mode sorts by this value). */
  sortValue?: (row: T) => string | number;
  /** Text the search box matches against (client mode). */
  filterValue?: (row: T) => string;
  align?: 'left' | 'right' | 'center';
  /** Width utility, e.g. "w-32". */
  className?: string;
  /**
   * Free text (item and product names, descriptions) may wrap. Other cells stay on one line, so
   * rows keep their dense height and a narrow screen scrolls the table sideways instead of
   * stacking dates and amounts into tall rows.
   */
  wrap?: boolean;
}

interface ManualMode {
  /** Server-paged lists (Paged<T> from api-contract): rows are already one page. */
  total: number;
  page: number;
  onPageChange: (page: number) => void;
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  search?: string;
  onSearchChange?: (search: string) => void;
}

export interface DataTableProps<T> {
  /** Accessible table name. Visually hidden unless `showCaption`. */
  caption: string;
  showCaption?: boolean;
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  loading?: boolean;
  /** Rows shown are from the previous page or filter while the next set loads: dimmed and aria-busy, never blanked. */
  refreshing?: boolean;
  error?: { message: string; onRetry?: () => void } | null;
  /** Shown when there are no rows and no search is active. */
  empty?: { title: string; description?: string; action?: ReactNode };
  searchable?: boolean;
  searchPlaceholder?: string;
  pageSize?: number;
  initialSort?: SortState;
  onRowClick?: (row: T) => void;
  /** Accessible label for a clickable row, e.g. row => `Open ${row.name}`. */
  rowLabel?: (row: T) => string;
  toolbar?: ReactNode;
  manual?: ManualMode;
  className?: string;
}

const alignClass = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;

export function DataTable<T>({
  caption,
  showCaption,
  columns,
  rows,
  getRowId,
  loading,
  refreshing,
  error,
  empty,
  searchable,
  searchPlaceholder = 'Search',
  pageSize = 25,
  initialSort,
  onRowClick,
  rowLabel,
  toolbar,
  manual,
  className,
}: DataTableProps<T>) {
  const [localSort, setLocalSort] = useState<SortState | null>(initialSort ?? null);
  const [localSearch, setLocalSearch] = useState('');
  const [localPage, setLocalPage] = useState(1);

  const sort = manual ? (manual.sort ?? null) : localSort;
  const search = manual ? (manual.search ?? '') : localSearch;
  const page = manual ? manual.page : localPage;

  const processed = useMemo(() => {
    if (manual) return rows;
    let out = rows;
    const q = localSearch.trim().toLowerCase();
    if (q) {
      out = out.filter((r) => columns.some((c) => (c.filterValue ?? c.sortValue)?.(r).toString().toLowerCase().includes(q)));
    }
    const col = localSort && columns.find((c) => c.id === localSort.columnId);
    if (col?.sortValue) {
      const dir = localSort!.direction === 'asc' ? 1 : -1;
      out = [...out].sort((a, b) => {
        const x = col.sortValue!(a);
        const y = col.sortValue!(b);
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
      });
    }
    return out;
  }, [manual, rows, columns, localSearch, localSort]);

  const total = manual ? manual.total : processed.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = manual ? processed : processed.slice((safePage - 1) * pageSize, safePage * pageSize);

  function setPage(p: number) {
    if (manual) manual.onPageChange(p);
    else setLocalPage(p);
  }
  function setSearch(s: string) {
    if (manual) manual.onSearchChange?.(s);
    else { setLocalSearch(s); setLocalPage(1); }
  }
  function toggleSort(columnId: string) {
    const next: SortState | null =
      sort?.columnId !== columnId ? { columnId, direction: 'asc' } : sort.direction === 'asc' ? { columnId, direction: 'desc' } : null;
    if (manual) manual.onSortChange?.(next);
    else setLocalSort(next);
  }

  const colSpan = columns.length;
  let body: ReactNode;
  if (loading) {
    body = Array.from({ length: Math.min(pageSize, 6) }, (_, i) => (
      <tr key={`sk-${i}`} className="h-row border-b border-line">
        {columns.map((c) => (
          <td key={c.id} className="px-3">
            <Skeleton shape="text" />
          </td>
        ))}
      </tr>
    ));
  } else if (error) {
    body = (
      <tr>
        <td colSpan={colSpan}>
          <EmptyState
            tone="error"
            icon={<AlertCircle />}
            title="Couldn’t load this list"
            description={error.message}
            action={error.onRetry && <Button variant="outline" size="sm" onClick={error.onRetry}>Try again</Button>}
          />
        </td>
      </tr>
    );
  } else if (visible.length === 0) {
    body = (
      <tr>
        <td colSpan={colSpan}>
          {search ? (
            <EmptyState
              icon={<Search />}
              title="No matches"
              description={`Nothing matches "${search}".`}
              action={<Button variant="ghost" size="sm" onClick={() => setSearch('')}>Clear search</Button>}
            />
          ) : (
            <EmptyState icon={<Inbox />} title={empty?.title ?? 'Nothing here yet'} description={empty?.description} action={empty?.action} />
          )}
        </td>
      </tr>
    );
  } else {
    body = visible.map((row, i) => (
      <motion.tr
        key={getRowId(row)}
        variants={i < STAGGER_ROWS ? fadeUp : undefined}
        onClick={onRowClick ? () => onRowClick(row) : undefined}
        onKeyDown={
          onRowClick
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(row); }
              }
            : undefined
        }
        tabIndex={onRowClick ? 0 : undefined}
        aria-label={onRowClick && rowLabel ? rowLabel(row) : undefined}
        className={cn('h-row border-b border-line', onRowClick && cn('cursor-pointer hover:bg-surface-hover', focusRing, 'focus-visible:-outline-offset-2'))}
      >
        {columns.map((c) => (
          <td key={c.id} className={cn('px-3 py-1.5 text-sm text-fg', c.wrap ? 'min-w-48' : 'whitespace-nowrap', alignClass[c.align ?? 'left'], c.className)}>
            {c.cell(row)}
          </td>
        ))}
      </motion.tr>
    ));
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {(searchable || toolbar) && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          {searchable && (
            <div className="w-full max-w-xs">
              <Input
                type="search"
                aria-label={`${searchPlaceholder} ${caption.toLowerCase()}`}
                placeholder={searchPlaceholder}
                leftIcon={<Search />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                rightSlot={search ? <IconButton label="Clear search" icon={<X />} size="sm" onClick={() => setSearch('')} /> : undefined}
              />
            </div>
          )}
          {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}

      <div className="overflow-x-auto rounded-md border border-line">
        <table className={cn('w-full border-collapse', refreshing && !loading && 'opacity-60')} aria-busy={loading || refreshing || undefined}>
          <caption className={cn('text-left', showCaption ? 'px-3 py-2 text-sm font-medium text-fg' : 'sr-only')}>{caption}</caption>
          <thead className="sticky top-0 z-sticky bg-surface-muted">
            <tr className="h-row border-b border-line-strong">
              {columns.map((c) => {
                const active = sort?.columnId === c.id;
                const ariaSort = active ? (sort!.direction === 'asc' ? 'ascending' : 'descending') : c.sortValue || manual?.onSortChange ? 'none' : undefined;
                const SortIcon = !active ? ArrowUpDown : sort!.direction === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th key={c.id} scope="col" aria-sort={ariaSort} className={cn('px-3 text-xs font-semibold uppercase tracking-wide text-fg-secondary', alignClass[c.align ?? 'left'], c.className)}>
                    {c.sortValue || manual?.onSortChange ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.id)}
                        className={cn('-mx-1 inline-flex min-h-9 items-center gap-1 rounded-sm px-1 uppercase hover:text-fg', c.align === 'right' && 'flex-row-reverse', focusRing)}
                      >
                        {c.header}
                        <SortIcon className={cn('size-3.5', active ? 'text-fg' : 'text-fg-subtle')} aria-hidden="true" />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <motion.tbody key={`${safePage}-${sort?.columnId}-${sort?.direction}`} variants={stagger} initial="hidden" animate="show">
            {body}
          </motion.tbody>
        </table>
      </div>

      {!loading && !error && total > 0 && <Pager label={caption} page={safePage} pageSize={pageSize} total={total} onPageChange={setPage} />}
    </div>
  );
}
