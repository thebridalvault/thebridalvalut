'use client';

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { AlertCircle, CalendarDays, CalendarRange, Check, Gift, Loader2, PauseCircle, ShoppingBag, Trash2, TriangleAlert, WifiOff } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { ProductImage } from '@/components/ui/ProductImage';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Stepper } from '@/components/ui/Stepper';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { addDays, diffDays } from '@/lib/day';
import { cartLine, shake } from '@/lib/motion';
import type { CartTotals, PricedLine } from '@/lib/pricing';
import type { AvailabilityConflict } from '@/services';
import { isOneOfAKind, usePosCart, type CartLine } from '@/stores/usePosCart';
import { usePos } from './PosContext';
import type { LineAvailability } from './useCart';

export interface CartPanelProps {
  totals: CartTotals;
  availability: Map<string, LineAvailability>;
  onPickDates: (lineId: string) => void;
  /** One date range for every rental line (D-211). */
  onPickAllDates: () => void;
  onDatesIntent: () => void;
  onRemove: (lineId: string) => void;
  onHold: () => void;
  onClear: () => void;
}

export function CartPanel({ totals, availability, onPickDates, onPickAllDates, onDatesIntent, onRemove, onHold, onClear }: CartPanelProps) {
  const lines = usePosCart((s) => s.lines);
  const wishlist = usePosCart((s) => s.wishlist);
  const heldCount = usePosCart((s) => s.held.length);
  const units = lines.reduce((n, l) => n + l.qty, 0);

  return (
    <section aria-labelledby="cart-heading" className="flex min-h-0 flex-col rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h2 id="cart-heading" className="text-lg font-semibold text-fg">
          Cart
        </h2>
        <span className="text-sm text-fg-secondary tabular" aria-live="polite">
          {lines.length ? `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · ${units} ${units === 1 ? 'item' : 'items'}` : 'Empty'}
        </span>
        {wishlist && (
          <Badge tone="neutral" icon={<Gift className="size-3.5" />}>
            Wishlist {wishlist.code}
            {wishlist.customerName ? ` · ${wishlist.customerName}` : ''}
          </Badge>
        )}
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" lift={false} leftIcon={<PauseCircle className="size-4" />} onClick={onHold} disabled={!lines.length} disabledReason="Nothing to hold yet">
            Hold <kbd className="text-xs text-fg-subtle">F7</kbd>
          </Button>
          <Button size="sm" variant="ghost" lift={false} leftIcon={<Trash2 className="size-4" />} onClick={onClear} disabled={!lines.length} disabledReason="The cart is already empty">
            Clear
          </Button>
        </div>
      </header>

      <AllRentalDates lines={lines} onPick={onPickAllDates} onIntent={onDatesIntent} />

      {lines.length === 0 ? (
        <EmptyState
          className="flex-1"
          icon={<ShoppingBag />}
          title="Scan or search to start"
          description={heldCount ? `${heldCount} held ${heldCount === 1 ? 'cart is' : 'carts are'} waiting. Open Held carts at the top to resume.` : 'Each item can be sold or rented. Rentals need dates and a customer.'}
        />
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto" aria-label="Cart lines">
          <AnimatePresence initial={false}>
            {lines.map((l, i) => (
              <motion.li key={l.id} variants={cartLine} initial="hidden" animate="show" exit="exit" className="overflow-hidden">
                <CartLineRow
                  line={l}
                  index={i}
                  priced={totals.lines[i]!}
                  availability={availability.get(l.id) ?? { state: 'checking' }}
                  onPickDates={() => onPickDates(l.id)}
                  onDatesIntent={onDatesIntent}
                  onRemove={() => onRemove(l.id)}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}

interface RowProps {
  line: CartLine;
  index: number;
  priced: PricedLine;
  availability: LineAvailability;
  onPickDates: () => void;
  onDatesIntent: () => void;
  onRemove: () => void;
}

function CartLineRow({ line, index, priced, availability, onPickDates, onDatesIntent, onRemove }: RowProps) {
  const { money, day, settings } = usePos();
  const { toast } = useToast();
  const setMode = usePosCart((s) => s.setMode);
  const setQty = usePosCart((s) => s.setQty);
  const setDates = usePosCart((s) => s.setDates);
  const applyAll = usePosCart((s) => s.applyDatesToAll);
  const setActive = usePosCart((s) => s.setActiveLine);
  const active = usePosCart((s) => s.activeLineId === line.id);
  // "Use these dates for all" only when another rental has different dates.
  const othersDiffer = usePosCart((s) => s.lines.some((l) => l.mode === 'rental' && l.id !== line.id && (l.startDate !== line.startDate || l.endDate !== line.endDate)));
  const p = line.product;
  const result = availability.state === 'checked' ? availability.result : null;
  const unavailable = result?.status === 'unavailable' || result?.status === 'product_unavailable';
  const controls = useAnimationControls();

  // One shake when a line turns unavailable (motion-system: conflict feedback), not on every refresh.
  const wasUnavailable = useRef(unavailable);
  useEffect(() => {
    if (unavailable && !wasUnavailable.current) void controls.start(shake);
    wasUnavailable.current = unavailable;
  }, [unavailable, controls]);

  const buffer = p.bufferDays ?? settings.rental.defaultBufferDays;
  const maxQty = isOneOfAKind(p) ? 1 : Math.max(line.qty, result && result.status !== 'product_unavailable' ? Math.max(result.availableQty, 1) : p.usableQty);
  const name = `${p.name} (line ${index + 1})`;

  return (
    <motion.article
      animate={controls}
      aria-label={name}
      aria-invalid={unavailable || undefined}
      onFocusCapture={() => !active && setActive(line.id)}
      className={cn('flex gap-3 border-b border-l-4 border-b-line px-3 py-3', active ? 'border-l-ink bg-surface-muted' : 'border-l-transparent', unavailable && 'border-l-danger')}
    >
      <ProductImage src={p.image?.url} alt="" sizes="56px" emptyLabel="" className="h-[4.5rem] w-14 shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-snug text-fg">
              <span className="mr-1.5 text-sm text-fg-subtle tabular">{index + 1}.</span>
              {p.name}
            </p>
            <p className="truncate text-xs text-fg-subtle tabular">
              {p.sku}
              {p.size ? ` · ${p.size}` : ''}
              {p.colour ? ` · ${p.colour}` : ''}
            </p>
          </div>
          <div className="text-right tabular">
            <p className="font-semibold text-fg" aria-label={`Line total ${priced.gross === null ? 'not priced yet' : money(priced.total)}`}>
              {priced.gross === null ? '—' : money(priced.total)}
            </p>
            {priced.discount > 0 && <p className="text-xs text-fg-secondary">incl. −{money(priced.discount)} off</p>}
          </div>
          <IconButton label={`Remove ${p.name}`} icon={<Trash2 />} size="sm" variant="ghost" onClick={onRemove} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label={`Sale or rental for ${p.name}`}
            value={line.mode}
            onValueChange={(m) => setMode(line.id, m)}
            options={[
              { value: 'sale', label: 'Sale', disabled: !p.sellable, disabledReason: 'This item is for rent only' },
              { value: 'rental', label: 'Rental', disabled: !p.rentable, disabledReason: 'This item is for sale only' },
            ]}
          />
          {isOneOfAKind(p) ? (
            <span className="text-sm text-fg-secondary">Qty 1 · one of a kind</span>
          ) : (
            <Stepper label={`Quantity of ${p.name}`} hideLabel value={line.qty} min={1} max={maxQty} onValueChange={(n) => setQty(line.id, n)} />
          )}
          <span className="text-xs text-fg-subtle tabular">
            {line.mode === 'sale'
              ? `${money(p.salePrice ?? 0)} each`
              : p.rentalPriceUnit === 'per_day'
                ? `${money(p.rentalPrice ?? 0)}/day${priced.rentalDays ? ` × ${priced.rentalDays} days` : ''}`
                : `${money(p.rentalPrice ?? 0)} per rental`}
            {priced.deposit > 0 && ` · deposit ${money(priced.deposit)}`}
          </span>
        </div>

        {line.mode === 'rental' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={line.startDate ? 'outline' : 'dark'}
              lift={false}
              leftIcon={<CalendarDays className="size-4" />}
              onClick={onPickDates}
              onPointerEnter={onDatesIntent}
              onFocus={onDatesIntent}
              aria-label={line.startDate && line.endDate ? `Rental dates for ${p.name}: ${day(line.startDate, { day: 'numeric', month: 'long' })} to ${day(line.endDate, { day: 'numeric', month: 'long' })}. Change` : `Choose rental dates for ${p.name}`}
            >
              {line.startDate && line.endDate
                ? `${day(line.startDate)} – ${day(line.endDate)} · ${diffDays(line.startDate, line.endDate) + 1} ${diffDays(line.startDate, line.endDate) === 0 ? 'day' : 'days'}`
                : 'Choose dates'}
            </Button>
            {line.endDate && (
              <span className="text-xs text-fg-subtle">
                {buffer > 0 ? `+${buffer} cleaning · free again ${day(addDays(line.endDate, buffer + 1))}` : 'No cleaning buffer'}
              </span>
            )}
            {line.startDate && line.endDate && othersDiffer && (
              <Button
                size="sm"
                variant="ghost"
                lift={false}
                leftIcon={<CalendarRange className="size-4" />}
                onClick={() => {
                  const n = applyAll(line.startDate!, line.endDate!);
                  toast({ tone: 'success', title: `Dates applied to ${n} rental lines`, duration: 3000 });
                }}
              >
                Use these dates for all rentals
              </Button>
            )}
          </div>
        )}

        <AvailabilityRow line={line} availability={availability} onSetQty={(n) => setQty(line.id, n)} onMove={(s, e) => setDates(line.id, s, e)} onPickDates={onPickDates} />
      </div>
    </motion.article>
  );
}

/**
 * Dates for every rental line at once (D-211), shown with two or more rentals: what's still
 * missing or the dates they share, and one button that opens the picker for all of them.
 */
function AllRentalDates({ lines, onPick, onIntent }: { lines: CartLine[]; onPick: () => void; onIntent: () => void }) {
  const { day } = usePos();
  const rentals = lines.filter((l) => l.mode === 'rental');
  if (rentals.length < 2) return null;
  const undated = rentals.filter((l) => !l.startDate || !l.endDate).length;
  const first = rentals[0]!;
  const shared = !undated && rentals.every((l) => l.startDate === first.startDate && l.endDate === first.endDate);
  const days = shared ? diffDays(first.startDate!, first.endDate!) + 1 : 0;
  const status = undated
    ? `${undated} of ${rentals.length} rentals ${undated === 1 ? 'needs' : 'need'} dates`
    : shared
      ? `All ${rentals.length} rentals: ${day(first.startDate!)} – ${day(first.endDate!)} · ${days} ${days === 1 ? 'day' : 'days'}`
      : `${rentals.length} rentals on different dates`;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-muted px-3 py-2">
      <CalendarRange className="size-4 shrink-0 text-fg-secondary" aria-hidden="true" />
      <span className={cn('text-sm', undated ? 'font-medium text-warning-text' : 'text-fg-secondary')} aria-live="polite">
        {status}
      </span>
      <Button
        size="sm"
        variant={undated ? 'dark' : 'outline'}
        lift={false}
        leftIcon={<CalendarDays className="size-4" />}
        onClick={onPick}
        onPointerEnter={onIntent}
        onFocus={onIntent}
        className="ml-auto"
      >
        {undated === rentals.length ? 'Choose dates for all' : 'Same dates for all'}
      </Button>
    </div>
  );
}

function AvailabilityRow({ line, availability, onSetQty, onMove, onPickDates }: { line: CartLine; availability: LineAvailability; onSetQty: (n: number) => void; onMove: (s: string, e: string) => void; onPickDates: () => void }) {
  const { day } = usePos();
  if (availability.state === 'needs-dates') {
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-warning-text">
        <CalendarDays className="size-4" aria-hidden="true" /> Choose dates to check availability
      </p>
    );
  }
  if (availability.state === 'checking') {
    return (
      <p className="flex items-center gap-1.5 text-sm text-fg-secondary">
        <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="inline-flex" aria-hidden="true">
          <Loader2 className="size-4" />
        </motion.span>
        Checking availability…
      </p>
    );
  }
  if (availability.state === 'unknown') {
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-warning-text">
        {availability.reason === 'offline' ? <WifiOff className="size-4" aria-hidden="true" /> : <AlertCircle className="size-4" aria-hidden="true" />}
        {availability.reason === 'offline' ? 'Can’t check availability offline' : 'Couldn’t check availability. Retrying…'}
      </p>
    );
  }

  const r = availability.result;
  if (r.status === 'available' || r.status === 'last_one') {
    return (
      <p className="flex items-center gap-1.5 text-sm font-medium text-success-text">
        <Check className="size-4" aria-hidden="true" />
        {r.status === 'last_one' ? (line.mode === 'rental' ? 'Available · last one for these dates' : 'Available · last one in stock') : 'Available'}
        {availability.refreshing && <span className="sr-only">, rechecking</span>}
      </p>
    );
  }
  if (r.status === 'product_unavailable') {
    const why = { not_found: 'it was removed from the catalogue', inactive: 'it is inactive or out of service', not_rentable: 'it is for sale only', not_sellable: 'it is for rent only' }[r.reason ?? 'inactive'];
    return (
      <div role="alert" className="flex items-start gap-1.5 rounded-md bg-danger-subtle px-2.5 py-2 text-sm text-danger-text">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-semibold">Not available:</span> {why}. Remove it to continue.
        </span>
      </div>
    );
  }

  // Unavailable for the requested dates or quantity.
  const partial = r.availableQty > 0;
  const length = line.startDate && line.endDate ? diffDays(line.startDate, line.endDate) : 0;
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-md bg-danger-subtle px-2.5 py-2 text-sm text-danger-text">
      <p className="flex items-start gap-1.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-semibold">Unavailable{line.mode === 'rental' ? ' for these dates' : ''}.</span>{' '}
          {partial ? `Only ${r.availableQty} of ${r.requestedQty} free.` : line.mode === 'sale' ? 'Every unit is sold or held for upcoming rentals.' : 'Every unit is taken.'}
        </span>
      </p>
      <ul className="ml-6 flex list-disc flex-col gap-0.5 pl-4 text-xs">
        {r.conflicts.slice(0, 3).map((c, i) => (
          <li key={i}>{describeConflict(c, day)}</li>
        ))}
        {r.conflicts.length > 3 && <li>and {r.conflicts.length - 3} more</li>}
      </ul>
      <div className="flex flex-wrap gap-2">
        {partial && (
          <Button size="sm" variant="outline" lift={false} onClick={() => onSetQty(r.availableQty)}>
            Set quantity to {r.availableQty}
          </Button>
        )}
        {r.nextAvailableStart && line.mode === 'rental' && (
          <Button size="sm" variant="outline" lift={false} onClick={() => onMove(r.nextAvailableStart!, addDays(r.nextAvailableStart!, length))}>
            Next free: {day(r.nextAvailableStart)} – {day(addDays(r.nextAvailableStart, length))}
          </Button>
        )}
        {line.mode === 'rental' && (
          <Button size="sm" variant="ghost" lift={false} onClick={onPickDates}>
            Pick other dates
          </Button>
        )}
      </div>
      {line.mode === 'rental' && !r.nextAvailableStart && <p className="text-xs">No free run of {length + 1} days in the next year.</p>}
    </div>
  );
}

function describeConflict(c: AvailabilityConflict, day: (d: string) => string): string {
  if (c.kind === 'cart') return c.blockedUntil === null ? `Line ${c.cartLineIndex! + 1} of this cart sells ${c.qty}.` : `Line ${c.cartLineIndex! + 1} of this cart already holds ${c.qty} for ${day(c.blockedFrom)} – ${day(c.blockedUntil)}.`;
  const until = c.blockedUntil!;
  const rented = c.endDate && c.endDate < until ? `${day(c.blockedFrom)} – ${day(c.endDate)}, cleaning until ${day(until)}` : `${day(c.blockedFrom)} – ${day(until)}`;
  const what = c.status === 'picked_up' ? 'Out with a customer' : c.status === 'returned' ? 'In cleaning' : 'Booked';
  return `${what}${c.qty > 1 ? ` (${c.qty})` : ''}: ${rented}`;
}
