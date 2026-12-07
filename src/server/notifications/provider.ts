import 'server-only';
import type { MetaErrorClass } from '@/lib/notifications/meta-errors';

/*
 * The messaging provider behind the outbox (docs/whatsapp/plan.md §3): Meta's Cloud API in
 * production, a console stand-in elsewhere, a fake in tests. Providers never throw: every outcome
 * is a value the worker can act on, and nothing they log holds a token or a full number.
 */

export interface TemplateMessage {
  /** E.164 with the plus sign (Meta adds the business's country code to a number without one). */
  to: string;
  template: string;
  language: string;
  /** Body values {{1}}…{{n}}, already cleaned. */
  bodyParams: string[];
  /** The PDF header, uploaded first. */
  document?: { mediaId: string; filename?: string };
  /** Our notification id, echoed back in status webhooks as biz_opaque_callback_data. */
  callbackRef?: string;
}

export interface ProviderFailure {
  ok: false;
  /** retry: try again later; others fail the message (see meta-errors.ts). */
  class: MetaErrorClass;
  /** The request may have reached Meta (a timeout or a dropped connection after sending). */
  unknownOutcome?: boolean;
  /** Meta's numeric code as text, or one of LOCAL_CODES. */
  code: string;
  /** Short, scrubbed. */
  title: string;
}

export type SendResult = { ok: true; id: string } | ProviderFailure;
export type UploadResult = { ok: true; id: string } | ProviderFailure;

export interface MessagingProvider {
  readonly name: 'meta' | 'console' | 'test';
  sendTemplate(msg: TemplateMessage): Promise<SendResult>;
  uploadMedia(bytes: Buffer, mimeType: string, filename: string): Promise<UploadResult>;
}
