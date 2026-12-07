'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Download, Mail, Printer } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { InvoicePreviewSkeleton } from '@/components/admin/PageSkeletons';
import { bookingKey, usePosSettings } from '@/components/bookings/shared';
import { DocPreview } from '@/components/print/DocPreview';
import { EmailDocumentModal, type DocumentEmail } from '@/components/print/EmailDocumentModal';
import { documentTitle, InvoiceDocument, type DocFormat } from '@/components/print/Invoice';
import { pageCss } from '@/components/print/print';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { rentalInvoice } from '@/lib/invoice';
import { api, errorMessage, isApiError } from '@/services';
import { usePaths } from '@/components/shells/paths';

const noSubscribe = () => () => {};
const FORMATS: { value: DocFormat; label: string }[] = [
  { value: 'a4', label: 'A4 invoice' },
  { value: 'thermal', label: '80 mm receipt' },
];

/**
 * AD-11i: print preview of a booking's rental invoice (D-199). The document shows at true size
 * (scaled down to fit), and a copy sits in a body-level .print-root with its @page, so the
 * browser's Print and a headless renderer both print only the document:
 *   puppeteer: goto(`/admin/bookings/${id}/invoice?format=a4`), waitForSelector('[data-print-ready]'),
 *   page.pdf({ preferCSSPageSize: true, printBackground: true }).
 */
export function InvoicePreview({ id }: { id: string }) {
  const paths = usePaths();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const format: DocFormat = params.get('format') === 'thermal' ? 'thermal' : 'a4';
  const online = useOnline();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [height, setHeight] = useState(0);
  const [email, setEmail] = useState<DocumentEmail | null>(null);
  const onMeasure = useCallback((h: number) => setHeight(h), []);

  const q = useQuery(bookingKey(id), () => api.bookings.get(id));
  const pos = usePosSettings();
  const data = q.data && q.data.booking.id === id ? q.data : undefined;
  const orderId = data?.booking.orderId;
  // The rental order holds the snapshot discount and tax; the invoice prints without them if it fails.
  const order = useQuery(orderId ? `order:${orderId}` : null, () => api.orders.get(orderId!));

  const setFormat = (f: DocFormat) => {
    const sp = new URLSearchParams(params);
    if (f === 'a4') sp.delete('format');
    else sp.set('format', f);
    router.replace(`${pathname}${sp.size ? `?${sp}` : ''}`, { scroll: false });
  };

  const error = (q.error && !q.pending && !data) || (pos.error && !pos.data) ? (q.error ?? pos.error) : null;
  if (error) {
    const missing = isApiError(error, 'NOT_FOUND');
    return (
      <>
        <Breadcrumbs items={[{ label: 'Bookings', href: paths.bookings }, { label: missing ? 'Not found' : 'Invoice' }]} />
        <EmptyState
          tone="error"
          size="comfortable"
          icon={<AlertCircle />}
          title={missing ? 'This booking doesn’t exist' : 'Couldn’t load the invoice'}
          description={missing ? 'The link may be wrong, or the booking was removed.' : errorMessage(error)}
          action={
            missing ? (
              <ButtonLink href={paths.bookings} variant="outline" size="sm">
                All bookings
              </ButtonLink>
            ) : (
              <Button variant="outline" size="sm" onClick={() => (q.error ? q.reload() : pos.reload())}>
                Try again
              </Button>
            )
          }
        />
      </>
    );
  }
  const orderReady = !orderId || order.data !== undefined || Boolean(order.error);
  if (!data || !pos.data || !orderReady) return <InvoicePreviewSkeleton />;

  const settings = pos.data;
  const b = data.booking;
  const model = rentalInvoice(b, data.payments, data.returns, order.data?.order);
  const title = documentTitle(model);
  const doc = <InvoiceDocument model={model} settings={settings} format={format} />;
  const lastReceipt = data.receipts.at(-1);

  const downloadPdf = () => window.open(api.orders.invoiceUrl(b.orderId, { bookingId: b.id, format }), '_blank', 'noopener');

  return (
    <>
      <Breadcrumbs items={[{ label: 'Bookings', href: paths.bookings }, { label: b.bookingNumber, href: paths.booking(b.id) }, { label: 'Invoice' }]} />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-display-md font-medium text-fg">
            {title} <span className="tabular">{model.number}</span>
          </h1>
          <p className="text-sm text-fg-secondary">
            {b.customer.name} · {model.isSlip ? 'Nothing paid yet, so this prints as a booking slip.' : `${data.payments.length} ${data.payments.length === 1 ? 'payment' : 'payments'} on record.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl label="Paper" options={FORMATS} value={format} onValueChange={setFormat} />
          <Button leftIcon={<Printer className="size-4" />} onClick={() => window.print()}>
            Print
          </Button>
          <Button variant="outline" leftIcon={<Download className="size-4" />} onClick={downloadPdf}>
            Download PDF
          </Button>
          {/* Customer emails are the WhatsApp fallback (docs/whatsapp): shown only while it is on. */}
          {settings.whatsapp.emailFallback && (
            <Button
              variant="outline"
              leftIcon={<Mail className="size-4" />}
              disabled={!online}
              disabledReason="You’re offline. Printing still works."
              onClick={() => setEmail({ orderId: b.orderId, document: 'invoice', title: `Email ${title.toLowerCase()} ${model.number}`, address: b.customer.email })}
            >
              Email
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-4">
        {Boolean(order.error) && (
          <Alert tone="warning" title="Discount and tax aren’t shown">
            The order behind this booking didn’t load ({errorMessage(order.error)}). Line amounts and the balance are right; try again for the tax breakdown.{' '}
            <button type="button" className="font-medium underline underline-offset-4" onClick={order.reload}>
              Try again
            </button>
          </Alert>
        )}
        {lastReceipt && (
          <p className="text-sm text-fg-secondary">
            Each payment also has its own receipt; the latest is <span className="font-medium tabular text-fg">{lastReceipt.number}</span>. Print receipts from the booking page.
          </p>
        )}
        <p className="text-sm text-fg-secondary">
          {format === 'a4' ? 'In the print dialog choose A4, scale 100% and turn headers and footers off.' : 'In the print dialog choose the receipt printer; the paper length follows the receipt.'}
        </p>
        <div className="rounded-lg border border-line bg-surface-muted p-4 sm:p-6">
          <DocPreview onMeasure={onMeasure}>{doc}</DocPreview>
        </div>
      </div>

      {hydrated &&
        createPortal(
          <div className="print-root" aria-hidden="true" data-print-ready={format === 'a4' || height > 0 ? 'true' : undefined} data-format={format}>
            <style>{pageCss(format, height)}</style>
            {doc}
          </div>,
          document.body
        )}

      {email && <EmailDocumentModal email={email} onClose={() => setEmail(null)} />}
    </>
  );
}
