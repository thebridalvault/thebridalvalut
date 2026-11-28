import type { BookingStatus } from '@/lib/booking-status';
import type { IsoDay } from '@/lib/day';
import type { BookingNotesInput, CancelInput, CompleteInput, ExtendInput, PickupInput, ReturnInput } from '@/validators/booking';
import { http } from './http';
import { presignedUpload } from './uploads';
import type { BookingCounts, BookingDetailResponse, BookingSummary, ExtendQuote, PageQuery, Paged, PaymentDTO, ReturnQuote, ReturnResult } from './types';

export interface BookingListQuery extends PageQuery {
  status?: BookingStatus;
  due?: 'pickup_today' | 'return_today' | 'overdue';
  /** Bookings whose dates overlap [from, to]. */
  from?: IsoDay;
  to?: IsoDay;
  productId?: string;
  customerId?: string;
  /** B5: the bookings of one order. */
  orderId?: string;
  /** D-76: booking number (BK-…), customer name or phone. */
  q?: string;
  /**
   * D-105: `current` = reserved, picked up or in cleaning (soonest start first);
   * `past` = completed or cancelled (newest first).
   */
  period?: 'current' | 'past';
}

type Idempotent = { idempotencyKey: string };

/** api-contract.md §3.7. */
export interface BookingsService {
  /** GET /api/bookings, newest first */
  list(query?: BookingListQuery): Promise<Paged<BookingSummary>>;
  /** GET /api/bookings/counts (D-157): one count per status tab for the same filters. */
  counts(query?: Omit<BookingListQuery, 'status' | 'page' | 'pageSize' | 'period'>): Promise<BookingCounts>;
  /** GET /api/bookings/[id] */
  get(id: string): Promise<BookingDetailResponse>;
  /** PATCH /api/bookings/[id]: notes (D-148). INVALID_TRANSITION */
  update(id: string, input: BookingNotesInput): Promise<BookingDetailResponse>;
  /** POST /api/bookings/[id]/pickup (T4). INVALID_TRANSITION, PICKUP_TOO_EARLY, PICKUP_BALANCE_DUE, FORBIDDEN (override by Staff), PAYMENT_* */
  pickup(id: string, input: PickupInput, options: Idempotent): Promise<BookingDetailResponse & { payments: PaymentDTO[] }>;
  /** POST /api/bookings/[id]/return (T6). dryRun → the quote only. INVALID_TRANSITION, DEPOSIT_REFUND_EXCEEDS_HELD, FORBIDDEN */
  return(id: string, input: ReturnInput & { dryRun: true }, options?: Partial<Idempotent>): Promise<{ quote: ReturnQuote }>;
  return(id: string, input: ReturnInput, options: Idempotent): Promise<ReturnResult>;
  /** POST /api/bookings/[id]/extend (T3). dryRun → the fee. BOOKING_CONFLICT { lines, latestEnd } (E2), INVALID_TRANSITION */
  extend(id: string, input: ExtendInput & { dryRun: true }, options?: Partial<Idempotent>): Promise<{ quote: ExtendQuote }>;
  extend(id: string, input: ExtendInput, options: Idempotent): Promise<BookingDetailResponse & { quote: ExtendQuote }>;
  /** POST /api/bookings/[id]/cancel (T5, Admin, D-302; step-up when it refunds). INVALID_TRANSITION, FORBIDDEN, REFUND_EXCEEDS_PAID, DEPOSIT_REFUND_EXCEEDS_HELD */
  cancel(id: string, input: CancelInput, options: Idempotent): Promise<BookingDetailResponse>;
  /** POST /api/bookings/[id]/complete (T7). VALIDATION_FAILED (early without a reason), INVALID_TRANSITION */
  complete(id: string, input: CompleteInput): Promise<BookingDetailResponse>;
  /**
   * A condition photo, stored privately (D-159): presign → storage → complete (D-238). The form
   * saves `key` in `photos`; `url` is a short-lived link for the thumbnail (api-contract §5 #5).
   */
  uploadPhoto(file: File): Promise<{ key: string; url: string }>;
}

const liveBookings: BookingsService = {
  list: (query) => http.get('/api/bookings', query),
  counts: (query) => http.get('/api/bookings/counts', query),
  get: (id) => http.get(`/api/bookings/${id}`),
  update: (id, input) => http.patch(`/api/bookings/${id}`, input),
  pickup: (id, input, { idempotencyKey }) => http.post(`/api/bookings/${id}/pickup`, input, { idempotencyKey }),
  return: ((id: string, input: ReturnInput, opts?: Partial<Idempotent>) => http.post(`/api/bookings/${id}/return`, input, { idempotencyKey: opts?.idempotencyKey })) as BookingsService['return'],
  extend: ((id: string, input: ExtendInput, opts?: Partial<Idempotent>) => http.post(`/api/bookings/${id}/extend`, input, { idempotencyKey: opts?.idempotencyKey })) as BookingsService['extend'],
  cancel: (id, input, { idempotencyKey }) => http.post(`/api/bookings/${id}/cancel`, input, { idempotencyKey }),
  complete: (id, input) => http.post(`/api/bookings/${id}/complete`, input),
  async uploadPhoto(file) {
    const { image } = await presignedUpload<{ image: { key: string; url: string } }>('booking_photo', file);
    return image;
  },
};

export const bookings: BookingsService = liveBookings;
