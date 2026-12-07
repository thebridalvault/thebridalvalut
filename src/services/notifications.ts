import { http } from './http';
import type { BookingMessages, NotificationDTO, NotificationListParams, NotificationStats, Paged, TestMessageResult, WhatsAppTemplateStatusDTO } from './types';

/** Customer WhatsApp messages (docs/whatsapp/plan.md §9). */
export interface NotificationsService {
  /** GET /api/notifications: newest first; filter by status, type, booking, order, customer, store days. */
  list(query?: NotificationListParams): Promise<Paged<NotificationDTO>>;
  /** GET /api/bookings/[id]/messages: the booking's messages (oldest first) and the customer's replies. */
  forBooking(bookingId: string): Promise<BookingMessages>;
  /** GET /api/notifications/stats: one store month by type (default this month). */
  stats(month?: string): Promise<NotificationStats>;
  /**
   * POST /api/notifications/[id]/resend: a new message with the amounts as of now. The same key
   * replays (a double click is one message). CONFLICT when one is already waiting to go.
   */
  resend(id: string, options: { idempotencyKey: string }): Promise<NotificationDTO>;
  /** POST /api/notifications/test: a sample message to your own phone. Admin, step-up, 10 an hour. */
  sendTest(): Promise<TestMessageResult>;
  /** GET /api/notifications/templates: Meta's last status per template. Admin. */
  templates(): Promise<WhatsAppTemplateStatusDTO[]>;
}

const liveNotifications: NotificationsService = {
  list: (query) => http.get('/api/notifications', query),
  forBooking: (bookingId) => http.get(`/api/bookings/${bookingId}/messages`),
  stats: (month) => http.get('/api/notifications/stats', month ? { month } : undefined),
  resend: (id, { idempotencyKey }) => http.post(`/api/notifications/${id}/resend`, undefined, { idempotencyKey }),
  sendTest: () => http.post('/api/notifications/test'),
  templates: () => http.get('/api/notifications/templates'),
};

export const notifications: NotificationsService = liveNotifications;
