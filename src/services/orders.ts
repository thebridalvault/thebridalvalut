import type { IsoDay } from '@/lib/day';
import type { BookingCreateInput, OrderPaymentInput, RefundInput } from '@/validators/booking';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { BookingSummary, CheckoutResult, OrderDTO, OrderKind, OrderStatus, OrderSummary, PageQuery, Paged, PaymentDTO, ReceiptDTO } from './types';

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
   * POST /api/orders/[id]/email: `to` defaults to the customer's email. A sale order sends its
   * invoice; a rental order sends receipt `receiptId` or, without one, the booking slip (D-192). VALIDATION_FAILED
   */
  email(id: string, body?: { to?: string; receiptId?: string }): Promise<{ queued: true; to: string }>;
  /** GET /api/orders, newest first */
  list(query?: OrderListQuery): Promise<Paged<OrderSummary>>;
  /** GET /api/orders/[id] */
  get(id: string): Promise<{ order: OrderDTO; payments: PaymentDTO[]; bookings: BookingSummary[] }>;
  /** POST /api/orders/[id]/payments with an Idempotency-Key. PAYMENT_METHOD_INVALID, PAYMENT_EXCEEDS_BALANCE { balanceDue } */
  addPayment(id: string, input: OrderPaymentInput, options: { idempotencyKey: string }): Promise<{ payment: PaymentDTO; balanceDue: number; receipt?: ReceiptDTO }>;
  /** POST /api/orders/[id]/refunds (Admin) with an Idempotency-Key. REFUND_EXCEEDS_PAID { refundable }, DEPOSIT_REFUND_EXCEEDS_HELD { held }, FORBIDDEN */
  refund(id: string, input: RefundInput, options: { idempotencyKey: string }): Promise<{ payment: PaymentDTO; order: OrderDTO }>;
}

const liveOrders: OrdersService = {
  list: (query) => http.get('/api/orders', query),
  get: (id) => http.get(`/api/orders/${id}`),
  create: (input, { idempotencyKey }) => http.post('/api/orders', input, { idempotencyKey }),
  email: (id, body = {}) => http.post(`/api/orders/${id}/email`, body),
  addPayment: (id, input, { idempotencyKey }) => http.post(`/api/orders/${id}/payments`, input, { idempotencyKey }),
  refund: (id, input, { idempotencyKey }) => http.post(`/api/orders/${id}/refunds`, input, { idempotencyKey }),
};

export const orders: OrdersService = API_MODE === 'live' ? liveOrders : lazyService(() => import('./mock/orders').then((m) => m.mockOrders));
