'use client';

import { useState } from 'react';
import { AlertCircle, AlertTriangle, CalendarHeart, ListChecks, Phone, Search, Users, WifiOff } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { ProductImage } from '@/components/ui/ProductImage';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { invalidate, useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { formatDayLabel, formatInstant } from '@/lib/day';
import { api, errorMessage, type WishlistQueueEntry } from '@/services';
import { WISHLIST_CODE_PATTERN } from '@/lib/kiosk-constants';
import { QUEUE_KEY, QUEUE_REFRESH_MS } from './queue-state';
import { useOpenWishlist } from './useOpenWishlist';

const clock = (iso: string) => formatInstant(iso, { hour: 'numeric', minute: '2-digit' });

function ago(iso: string, now: number | null) {
  if (now === null) return '';
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${min % 60} min ago`;
}

function Row({ entry, positions, now, busy, disabled, onOpen, onDismiss }: { entry: WishlistQueueEntry; positions: Map<string, number>; now: number | null; busy: boolean; disabled: string | null; onOpen: () => void; onDismiss: () => void }) {
  const next = entry.position === 1;
  return (
    <li className={cn('flex flex-col gap-3 rounded-md border p-3', next ? 'border-ink' : 'border-line')}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-base font-semibold tabular', next ? 'bg-ink text-white' : 'bg-surface-sunken text-fg')}>
          {entry.position}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-fg">{entry.customerName}</span>
            {next && <Badge tone="dark" size="sm">Next</Badge>}
            <span className="sr-only">Number {entry.position} in the queue.</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-fg-secondary">
            <span className="inline-flex items-center gap-1 tabular">
              <Phone className="size-3.5" aria-hidden="true" /> {entry.phone}
            </span>
            <span className="tabular">
              Sent {clock(entry.createdAt)} · {ago(entry.createdAt, now)}
            </span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex shrink-0 gap-1" aria-hidden="true">
          {entry.thumbs.map((t) => (
            <ProductImage key={t.url} src={t.url} alt="" sizes="40px" emptyLabel="" className="h-12 w-9 rounded-sm" />
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg">
          <span className="font-medium">
            {entry.itemCount} {entry.itemCount === 1 ? 'piece' : 'pieces'}
          </span>
          {entry.eventDate && (
            <span className="inline-flex items-center gap-1 text-fg-secondary">
              <CalendarHeart className="size-3.5" aria-hidden="true" /> Event {formatDayLabel(entry.eventDate, { day: 'numeric', month: 'short' })}
            </span>
          )}
        </p>
      </div>

      {(entry.sameNumberCount > 0 || entry.contested.length > 0) && (
        <ul className="flex flex-col gap-1.5" aria-label="Notes for staff">
          {entry.sameNumberCount > 0 && (
            <li>
              <Badge tone="info" size="sm" icon={<Users className="size-3.5" />}>
                {entry.sameNumberCount === 1 ? 'Another list from this number' : `${entry.sameNumberCount} other lists from this number`}
              </Badge>
            </li>
          )}
          {entry.contested.map((c) => (
            <li key={c.productId} className="flex items-start gap-1.5 rounded-sm bg-warning-subtle px-2 py-1 text-sm text-warning-text">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">{c.productName}</span>: {c.earlier.customerName} (#{positions.get(c.earlier.code) ?? '?'}) asked first, at {clock(c.earlier.createdAt)}.
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <Button variant="dark" size="lg" lift={false} className="flex-1" loading={busy} loadingText="Opening" disabled={Boolean(disabled)} disabledReason={disabled ?? undefined} onClick={onOpen}>
          Open and bill
        </Button>
        <Button variant="ghost" size="lg" lift={false} disabled={Boolean(disabled) || busy} disabledReason={disabled ?? undefined} onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </li>
  );
}

/**
 * P-02 as a queue (D-186): lists sent from the kiosk, strictly in the order they arrived (D-188).
 * "Open and bill" puts the list on the counter with its customer; a code can still be typed below.
 */
export function KioskQueueDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const online = useOnline();
  const now = useNow();
  const { toast } = useToast();
  const queue = useQuery(QUEUE_KEY, () => api.wishlists.queue(), { refreshInterval: QUEUE_REFRESH_MS });
  const { run, busy, dialog } = useOpenWishlist();
  const [dismissing, setDismissing] = useState<WishlistQueueEntry | null>(null);
  const [code, setCode] = useState('');
  const items = queue.data?.items ?? [];
  const positions = new Map(items.map((i) => [i.code, i.position]));
  const disabled = online ? null : 'You’re offline. Kiosk lists need a connection.';

  async function openList(c: string) {
    if (await run(c)) {
      setCode('');
      onOpenChange(false);
    }
  }

  let body;
  if (!queue.data && queue.error) {
    body = !online ? (
      <EmptyState icon={<WifiOff />} title="You’re offline" description="Kiosk lists appear here when the connection is back." />
    ) : (
      <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load the kiosk lists" description={errorMessage(queue.error)} action={<Button variant="outline" size="sm" onClick={queue.reload}>Try again</Button>} />
    );
  } else if (!queue.data) {
    body = (
      <div role="status" aria-busy="true" aria-label="Loading kiosk lists" className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-40 w-full" />
        ))}
      </div>
    );
  } else if (!items.length) {
    body = <EmptyState icon={<ListChecks />} title="No kiosk lists waiting" description="When a customer sends a wishlist from the kiosk, it appears here with their name, number and the time they sent it." />;
  } else {
    body = (
      <ol className="flex flex-col gap-3" aria-label="Kiosk lists, first sent first">
        {items.map((entry) => (
          <Row
            key={entry.code}
            entry={entry}
            positions={positions}
            now={now}
            busy={busy === entry.code}
            disabled={disabled ?? (busy && busy !== entry.code ? 'Another list is opening.' : null)}
            onOpen={() => void openList(entry.code)}
            onDismiss={() => setDismissing(entry)}
          />
        ))}
      </ol>
    );
  }

  const typed = code.trim().toUpperCase();
  const valid = WISHLIST_CODE_PATTERN.test(typed);

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title="Kiosk lists"
        description="First sent, first served. Open a list to bill it: its pieces and the customer fill in."
        footer={
          <form
            noValidate
            className="flex w-full items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void openList(typed);
            }}
          >
            <FormField label="Have a code?" hint="The 6 characters on the kiosk screen." className="flex-1">
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} autoComplete="off" spellCheck={false} maxLength={6} placeholder="K7M2QX" className="font-mono uppercase tracking-[0.3em]" />
            </FormField>
            <Button type="submit" variant="outline" leftIcon={<Search className="size-4" />} loading={busy === typed} loadingText="Opening" disabled={!valid || Boolean(disabled)} disabledReason={disabled ?? 'Enter all 6 characters'}>
              Open
            </Button>
          </form>
        }
      >
        <p className="sr-only" aria-live="polite">
          {queue.data ? `${items.length} ${items.length === 1 ? 'list' : 'lists'} waiting.` : ''}
        </p>
        {body}
      </Drawer>
      {dialog}
      <ConfirmDialog
        open={dismissing !== null}
        onOpenChange={(o) => !o && setDismissing(null)}
        title={`Take ${dismissing?.customerName ?? 'this'}’s list off the queue?`}
        description="Use this when the customer has left. The list can’t be opened afterwards; nothing was reserved."
        confirmLabel="Dismiss list"
        cancelLabel="Keep it"
        destructive
        onConfirm={async () => {
          if (!dismissing) return;
          try {
            await api.wishlists.dismiss(dismissing.code);
            toast({ tone: 'info', title: `${dismissing.customerName}’s list dismissed`, duration: 3000 });
          } catch (e) {
            toast({ tone: 'error', title: 'Couldn’t dismiss the list', description: errorMessage(e) });
          } finally {
            void invalidate(QUEUE_KEY);
            setDismissing(null);
          }
        }}
      />
    </>
  );
}
