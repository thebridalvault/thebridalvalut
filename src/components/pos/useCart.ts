'use client';

import { useEffect } from 'react';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { priceCart, type CartTotals } from '@/lib/pricing';
import { api, type AvailabilityLineResult } from '@/services';
import type { AvailabilityCheckInput } from '@/validators/booking';
import { toCartProduct, usePosCart, type CartLine } from '@/stores/usePosCart';
import { usePos } from './PosContext';

/** What the cart knows about one line's availability right now. */
export type LineAvailability =
  | { state: 'needs-dates' }
  | { state: 'checking' }
  | { state: 'unknown'; reason: 'offline' | 'error' }
  | { state: 'checked'; result: AvailabilityLineResult; refreshing: boolean };

/** Lines that can be checked: sales, and rentals with both dates. */
const checkable = (l: CartLine) => l.mode === 'sale' || (l.startDate !== null && l.endDate !== null);

const sameRequest = (l: CartLine, r: AvailabilityLineResult) =>
  r.productId === l.product.id && r.type === l.mode && r.requestedQty === l.qty && (l.mode === 'sale' || (r.startDate === l.startDate && r.endDate === l.endDate));

/**
 * Live availability for every line (advisory, E1): one POST /api/availability/check for the
 * whole cart, in cart order, so two lines can't both count on the last unit. Refreshed every
 * 30 s while the cart has rentals (another terminal may book), and on focus. While a new answer
 * loads, a line keeps its previous answer only if that answer was for the same request.
 */
export function useCartAvailability(lines: CartLine[]) {
  const online = useOnline();
  const checked = lines.filter(checkable);
  const input: AvailabilityCheckInput = {
    lines: checked.map((l) =>
      l.mode === 'sale' ? { type: 'sale', productId: l.product.id, qty: l.qty } : { type: 'rental', productId: l.product.id, qty: l.qty, startDate: l.startDate!, endDate: l.endDate! }
    ),
  };
  const key = checked.length ? `pos:availability:${JSON.stringify(input.lines)}` : null;
  const query = useQuery(key, () => api.availability.check(input), { refreshInterval: lines.some((l) => l.mode === 'rental') ? 30_000 : undefined });

  const byLine = new Map<string, LineAvailability>();
  let i = 0;
  for (const l of lines) {
    if (!checkable(l)) {
      byLine.set(l.id, { state: 'needs-dates' });
      continue;
    }
    const idx = i++;
    // Same position and same request, or (while a new answer loads) the same request anywhere.
    const r = query.data?.lines[idx] && sameRequest(l, query.data.lines[idx]) ? query.data.lines[idx] : undefined;
    if (r && !query.stale) byLine.set(l.id, { state: 'checked', result: r, refreshing: query.loading });
    else if (r) byLine.set(l.id, { state: 'checked', result: r, refreshing: true });
    else if (!online) byLine.set(l.id, { state: 'unknown', reason: 'offline' });
    else if (query.error && !query.loading) byLine.set(l.id, { state: 'unknown', reason: 'error' });
    else byLine.set(l.id, { state: 'checking' });
  }
  return { byLine, error: query.error, reload: query.reload, today: query.data?.today };
}

/**
 * Keeps the cart's product snapshots current (price, deposit, buffer, status), so totals use
 * today's prices (E25) and a product deactivated meanwhile shows as unavailable.
 */
export function useFreshCartProducts(lines: CartLine[]) {
  const refresh = usePosCart((s) => s.refreshProducts);
  const ids = [...new Set(lines.map((l) => l.product.id))].sort();
  const { data } = useQuery(ids.length ? `pos:cart-products:${ids.join(',')}` : null, () => api.products.list({ ids: ids.join(','), pageSize: 100 }));
  useEffect(() => {
    if (data) refresh(data.items.map(toCartProduct));
  }, [data, refresh]);
}

/** Live totals with the same maths the checkout handler uses (D-122). */
export function useCartTotals(): CartTotals {
  const { settings } = usePos();
  const lines = usePosCart((s) => s.lines);
  const discount = usePosCart((s) => s.discount);
  return priceCart(
    lines.map((l) => ({ type: l.mode, qty: l.qty, startDate: l.startDate, endDate: l.endDate, product: l.product })),
    settings,
    discount
  );
}
