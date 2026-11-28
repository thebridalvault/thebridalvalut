import type { IsoDay } from '@/lib/day';
import type { BookingCreateInput, OrderPaymentInput, OrderQuoteInput, RefundInput } from '@/validators/booking';
import { http } from './http';
import type { BookingSummary, CheckoutResult, OrderDTO, OrderKind, OrderQuote, OrderStatus, OrderSummary, PageQuery, Paged, PaymentDTO, ReceiptDTO } from './types';

export interface OrderListQuery extends PageQuery {
  from?: IsoDay;
  to?: IsoDay;
  createdBy?: string;
  status?: OrderStatus;
  kind?: OrderKind;
  /** D-76: invoice or booking number, or customer name. */
  q?: string;
}

/** api-contract.md §3.6. */
export interface OrdersService {
  /**
   * POST /api/orders (checkout) with an Idempotency-Key: a retry with the same key returns the
   * first answer. A mixed cart makes a sale order and a rental order together, or neither (D-191).
   * BOOKING_CONFLICT, STOCK_INSUFFICIENT, PRODUCT_UNAVAILABLE, BACKDATE_NOT_ALLOWED,
   * PAYMENT_METHOD_INVALID, PAYMENT_EXCEEDS_BALANCE, PRODUCT_NOT_SELLABLE, PRODUCT_NOT_RENTABLE, FORBIDDEN
   */
  create(input: BookingCreateInput, options: { idempotencyKey: string }): Promise<CheckoutResult>;
  /**
   * POST /api/orders/quote (B5): the cart priced on the server with per-line availability and the
   * next free start. Nothing is held. No screen uses it yet (the register prices with pricing.ts).
   */
  quote(input: OrderQuoteInput): Promise<OrderQuote>;
  /**
   * POST /api/orders/[id]/email: `to` defaults to the customer's email. A sale order sends its
   * invoice; a rental order sends receipt `receiptId` or, without one, the booking slip (D-192);
   * `document: 'invoice'` sends a rental order's full invoice (D-199). VALIDATION_FAILED
   */
  email(id: string, body?: { to?: string; receiptId?: string; document?: 'invoice' }): Promise<{ queued: true; to: string }>;
  /**
   * GET /api/orders/[id]/invoice?format=a4|thermal[&bookingId] → application/pdf, rendered on the
   * server from the print preview page (D-199). A URL to open, not a fetch: the browser downloads it.
   */
  invoiceUrl(id: string, query?: { format?: 'a4' | 'thermal'; bookingId?: string }): string;
  /** GET /api/orders, newest first */
  list(query?: OrderListQuery): Promise<Paged<OrderSummary>>;
  /** GET /api/orders/[id] */
  get(id: string): Promise<{ order: OrderDTO; payments: PaymentDTO[]; bookings: BookingSummary[] }>;
  /** POST /api/orders/[id]/payments with an Idempotency-Key. PAYMENT_METHOD_INVALID, PAYMENT_EXCEEDS_BALANCE { balanceDue } */
  addPayment(id: string, input: OrderPaymentInput, options: { idempotencyKey: string }): Promise<{ payment: PaymentDTO; balanceDue: number; receipt?: ReceiptDTO }>;
  /** POST /api/orders/[id]/refunds (Admin) with an Idempotency-Key. REFUND_EXCEEDS_PAID { refundable }, DEPOSIT_REFUND_EXCEEDS_HELD { held }, FORBIDDEN */
  refund(id: string, input: RefundInput, options: { idempotencyKey: string }): Promise<{ payment: PaymentDTO; order: OrderDTO }>;
}

function invoiceUrl(id: string, query: { format?: 'a4' | 'thermal'; bookingId?: string } = {}) {
  const sp = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])));
  return `/api/orders/${id}/invoice${sp.size ? `?${sp}` : ''}`;
}

const liveOrders: OrdersService = {
  list: (query) => http.get('/api/orders', query),
  get: (id) => http.get(`/api/orders/${id}`),
  create: (input, { idempotencyKey }) => http.post('/api/orders', input, { idempotencyKey }),
  quote: (input) => http.post('/api/orders/quote', input),
  // B7: live with the email service. Customer emails arrive masked since B4 ("a•••@gmail.com"):
  // a masked address left in the field means "the customer's own", which the server fills in.
  email: (id, body = {}) => {
    const { to, ...rest } = body;
    return http.post(`/api/orders/${id}/email`, to && !to.includes('•') ? { ...rest, to } : rest);
  },
  invoiceUrl,
  addPayment: (id, input, { idempotencyKey }) => http.post(`/api/orders/${id}/payments`, input, { idempotencyKey }),
  refund: (id, input, { idempotencyKey }) => http.post(`/api/orders/${id}/refunds`, input, { idempotencyKey }),
};

export const orders: OrdersService = liveOrders;
