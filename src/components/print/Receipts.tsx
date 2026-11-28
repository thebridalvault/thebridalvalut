'use client';

import { FileText, Printer } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Button, ButtonLink } from '@/components/ui/Button';
import { api, type BookingDetailResponse, type PosSettings, type ReceiptDTO } from '@/services';
import { RentalReceipt } from './Documents';
import { printDocument } from './print';
import { usePaths } from '@/components/shells/paths';

/**
 * Prints a rental receipt with the booking as it stands now (D-192). Fetches the booking first,
 * so a receipt printed from a toast after the dialog closed shows the new balance.
 */
export async function printReceipt(bookingId: string, receiptId: string, settings: PosSettings) {
  const res = await api.bookings.get(bookingId);
  const receipt = res.receipts.find((r) => r.id === receiptId);
  if (receipt) printDocument(<RentalReceipt settings={settings} booking={res.booking} receipt={receipt} />);
}

/** Toast action after an action that took money in: "Print receipt RCP-…". */
export function receiptToast(res: Pick<BookingDetailResponse, 'booking' | 'receipt'>, settings: PosSettings) {
  const r = res.receipt;
  return r ? { action: { label: `Print receipt ${r.number}`, onClick: () => void printReceipt(res.booking.id, r.id, settings) } } : {};
}

/** The booking's receipts, newest first, each printable; the invoice page is always a click away. */
export function ReceiptList({ data, settings }: { data: BookingDetailResponse; settings: PosSettings }) {
  const paths = usePaths();
  const { instant } = useStore();
  const receipts: ReceiptDTO[] = [...data.receipts].reverse();
  return (
    <div className="flex flex-col gap-2">
      {receipts.length === 0 ? (
        <p className="text-sm text-fg-subtle">No receipts yet. One is issued each time money is taken on this booking.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line text-sm">
          {receipts.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="flex flex-col">
                <span className="font-medium tabular text-fg">{r.number}</span>
                <span className="text-xs text-fg-subtle">
                  {instant(r.at)} · <StoreMoney amount={r.total} />
                </span>
              </span>
              <Button size="sm" variant="ghost" lift={false} leftIcon={<Printer className="size-4" />} aria-label={`Print receipt ${r.number}`} onClick={() => printDocument(<RentalReceipt settings={settings} booking={data.booking} receipt={r} />)}>
                Print
              </Button>
            </li>
          ))}
        </ul>
      )}
      {/* D-199: the full invoice (or the booking slip before any payment), A4 or 80 mm, with print, PDF and email. */}
      <ButtonLink href={paths.invoice(data.booking.id)} size="sm" variant="ghost" className="self-start" leftIcon={<FileText className="size-4" />}>
        {data.receipts.length ? 'Invoice' : 'Booking slip'}: preview and print
      </ButtonLink>
    </div>
  );
}
