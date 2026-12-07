import 'server-only';
import { classifyMetaError, LOCAL_CODES } from '@/lib/notifications/meta-errors';
import { env } from '../env';
import { scrubText } from '../log';
import type { MessagingProvider, ProviderFailure, SendResult, TemplateMessage, UploadResult } from './provider';

/*
 * Meta's WhatsApp Cloud API (checked against Meta's docs on 2026-12-04, docs/whatsapp/plan.md):
 *   POST https://graph.facebook.com/{version}/{phone-number-id}/messages   type: template
 *   POST https://graph.facebook.com/{version}/{phone-number-id}/media      multipart, 100 MB PDFs, ids last 30 days
 * The version is pinned in WHATSAPP_GRAPH_API_VERSION. Bearer token from WHATSAPP_ACCESS_TOKEN,
 * never logged; error text is scrubbed of numbers and tokens before it is stored.
 */

const GRAPH = 'https://graph.facebook.com';
const SEND_TIMEOUT_MS = 8_000;
const UPLOAD_TIMEOUT_MS = 20_000;

/** Errors before any byte left (DNS, refused): the request never reached Meta, so retrying is safe. */
const NOT_SENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

interface GraphError {
  error?: { message?: string; code?: number; error_subcode?: number; error_data?: { details?: string } };
}

export const isConfigured = () => Boolean(env().WHATSAPP_ACCESS_TOKEN && env().WHATSAPP_PHONE_NUMBER_ID);

const notConfigured: ProviderFailure = { ok: false, class: 'config', code: LOCAL_CODES.notConfigured, title: 'WhatsApp credentials are not set' };

/** A failed fetch: did the request get out? `idempotent` calls (media uploads) are always safe to repeat. */
function thrown(e: unknown, idempotent: boolean): ProviderFailure {
  const err = e as { name?: string; cause?: { code?: string } };
  const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
  const notSent = Boolean(err?.cause?.code && NOT_SENT.has(err.cause.code));
  const unknownOutcome = !idempotent && !notSent;
  return { ok: false, class: 'retry', unknownOutcome, code: LOCAL_CODES.network, title: timedOut ? 'Timed out' : scrubText(String(err?.cause?.code ?? err?.name ?? 'fetch failed'), 60) };
}

async function failed(res: Response): Promise<ProviderFailure> {
  const body = (await res.json().catch(() => ({}))) as GraphError;
  const code = body.error?.code;
  const title = scrubText(body.error?.message ?? `HTTP ${res.status}`, 200);
  return { ok: false, class: classifyMetaError(res.status, code), code: code !== undefined ? String(code) : `http_${res.status}`, title };
}

export function templateBody(msg: TemplateMessage, opts: { callbackData: boolean; documentFilename: boolean }) {
  const components: unknown[] = [];
  if (msg.document) {
    const document: Record<string, string> = { id: msg.document.mediaId };
    // Unverified for template headers on 2026-12-04: on only once a staging send shows Meta accepts it.
    if (opts.documentFilename && msg.document.filename) document.filename = msg.document.filename;
    components.push({ type: 'header', parameters: [{ type: 'document', document }] });
  }
  components.push({ type: 'body', parameters: msg.bodyParams.map((text) => ({ type: 'text', text })) });
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: msg.to,
    type: 'template',
    template: { name: msg.template, language: { code: msg.language }, components },
    ...(opts.callbackData && msg.callbackRef ? { biz_opaque_callback_data: msg.callbackRef } : {}),
  };
}

export function metaCloudProvider(): MessagingProvider {
  return {
    name: 'meta',
    async sendTemplate(msg: TemplateMessage): Promise<SendResult> {
      if (!isConfigured()) return notConfigured;
      const e = env();
      let res: Response;
      try {
        res = await fetch(`${GRAPH}/${e.WHATSAPP_GRAPH_API_VERSION}/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
          method: 'POST',
          headers: { authorization: `Bearer ${e.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' },
          body: JSON.stringify(templateBody(msg, { callbackData: e.WHATSAPP_CALLBACK_DATA, documentFilename: e.WHATSAPP_DOCUMENT_FILENAME })),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
      } catch (err) {
        return thrown(err, false);
      }
      if (!res.ok) return failed(res);
      const body = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[] };
      const id = body.messages?.[0]?.id;
      // Accepted without an id would be a contract change on Meta's side: treat it like a timeout.
      return id ? { ok: true, id } : { ok: false, class: 'retry', unknownOutcome: true, code: LOCAL_CODES.unknownOutcome, title: 'Accepted without a message id' };
    },

    async uploadMedia(bytes: Buffer, mimeType: string, filename: string): Promise<UploadResult> {
      if (!isConfigured()) return notConfigured;
      const e = env();
      const form = new FormData();
      form.set('messaging_product', 'whatsapp');
      form.set('type', mimeType);
      form.set('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), filename);
      let res: Response;
      try {
        res = await fetch(`${GRAPH}/${e.WHATSAPP_GRAPH_API_VERSION}/${e.WHATSAPP_PHONE_NUMBER_ID}/media`, {
          method: 'POST',
          headers: { authorization: `Bearer ${e.WHATSAPP_ACCESS_TOKEN}` },
          body: form,
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
        });
      } catch (err) {
        return thrown(err, true);
      }
      if (!res.ok) return failed(res);
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return body.id ? { ok: true, id: body.id } : { ok: false, class: 'retry', code: LOCAL_CODES.network, title: 'Upload returned no media id' };
    },
  };
}
