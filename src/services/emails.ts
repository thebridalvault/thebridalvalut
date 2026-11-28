import type { EmailTemplateKey } from '@/lib/email-templates';
import { http } from './http';

/** api-contract §3.10 (Phase 9, D-200): email templates. Admin only. */
export interface EmailsService {
  /**
   * POST /api/emails/test { template, to }: renders the template with sample data and the store's
   * settings and sends it to `to` with "[Test]" in the subject (development: .data/outbox).
   * VALIDATION_FAILED (bad address or template), FORBIDDEN, RATE_LIMITED (10 an hour)
   */
  sendTest(input: { template: EmailTemplateKey; to: string }): Promise<{ queued: true; to: string }>;
}

const liveEmails: EmailsService = {
  sendTest: (input) => http.post('/api/emails/test', input),
};

export const emails: EmailsService = liveEmails;
