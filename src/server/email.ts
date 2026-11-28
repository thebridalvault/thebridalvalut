import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EmailLog, MAX_EMAIL_ATTEMPTS } from '@/models/EmailLog';
import type { EmailTemplateKey } from '@/lib/email-templates';
import { renderEmail, type EmailContext, type EmailData } from '@/lib/email/templates';
import { pepperHash } from './crypto';
import { env } from './env';
import { log as logLine, scrubText } from './log';
import type { StoredSettings } from './settings';

/*
 * Outgoing email through Resend (D-240), sent from no-reply@EMAIL_FROM_DOMAIN with the store's
 * sender name; replies go to the store's own address. Auth emails carry only a link, never a
 * password or a code. Every send is logged in EmailLog with the recipient hashed. Sending never
 * throws: a failed email is logged and the caller carries on (the admin still gets the link).
 *
 * Emails that must go at most once (reminders, confirmations) pass a `dedupeKey`: the EmailLog row
 * is claimed BEFORE the provider is called, so two callers can't both send (D-339). The same key
 * goes to Resend as its Idempotency-Key, which also drops a repeat on the provider's side.
 */

export interface OutgoingEmail {
  to: string;
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  /** Resend drops a second request with the same key within 24 h. */
  idempotencyKey?: string;
}

export type EmailTransport = (msg: OutgoingEmail) => Promise<{ id?: string }>;

const resend: EmailTransport = async (msg) => {
  const key = env().RESEND_API_KEY;
  if (!key) throw new Error('not_configured');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(msg.idempotencyKey ? { 'idempotency-key': msg.idempotencyKey } : {}) },
    body: JSON.stringify({ from: msg.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.replyTo ? { reply_to: msg.replyTo } : {}) }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`resend_${res.status}`);
  return ((await res.json().catch(() => ({}))) as { id?: string }) ?? {};
};

/**
 * Development without RESEND_API_KEY (D-341): each email is written to `.data/outbox/` (git-ignored)
 * as `.html` plus a `.json` with to, subject and text, so links and wording can be checked locally.
 * Development only: tests install their own transport, and production requires the key.
 */
const devOutbox: EmailTransport = async (msg) => {
  const dir = join(process.cwd(), '.data', 'outbox');
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}.html`), msg.html);
  await writeFile(join(dir, `${id}.json`), JSON.stringify({ to: msg.to, from: msg.from, subject: msg.subject, text: msg.text }, null, 2));
  return { id: `dev-${id}` };
};

const providerFor = (): EmailTransport => (env().NODE_ENV === 'development' && !env().RESEND_API_KEY ? devOutbox : resend);

let transport: EmailTransport | null = null;

/** Tests capture mail instead of sending it. */
export function setEmailTransport(t: EmailTransport | null) {
  transport = t;
}

export function emailContext(s: StoredSettings): EmailContext {
  return {
    store: { storeName: s.storeName, address: s.address, phone: s.phone, email: s.email },
    currency: s.currency,
    currencyMinorDigits: s.currencyMinorDigits,
    locale: s.locale,
    timezone: s.timezone,
  };
}

function sender(s: StoredSettings): { from: string; replyTo?: string } {
  const domain = env().EMAIL_FROM_DOMAIN ?? 'localhost';
  const name = (s.emailSender.fromName || s.storeName).replace(/["<>\r\n]/g, '');
  return { from: `"${name}" <no-reply@${domain}>`, replyTo: s.emailSender.fromAddress || s.email || undefined };
}

export interface SendMeta {
  userId?: string;
  bookingId?: string;
  orderId?: string;
  /** Send at most once per key (e.g. `pickup-reminder:<bookingId>`); a repeat answers 'duplicate'. */
  dedupeKey?: string;
  /** A test send from Settings: "[Test]" in the subject (AD-13). */
  test?: boolean;
}

export type SendOutcome = 'sent' | 'failed' | 'duplicate';

const isDuplicateKey = (e: unknown) => (e as { code?: number } | null)?.code === 11000;

/**
 * Claims the EmailLog row for a once-only email. True when this caller may send: a new key, or
 * one whose earlier attempts failed (fewer than MAX_EMAIL_ATTEMPTS). A row still `queued` from a
 * run that died mid-send stays claimed: never sending twice wins over sending late.
 */
async function claim(log: Record<string, unknown>, dedupeKey: string): Promise<boolean> {
  try {
    await EmailLog.create({ ...log, dedupeKey, status: 'queued', attempts: 1 });
    return true;
  } catch (e) {
    if (!isDuplicateKey(e)) throw e;
  }
  const retry = await EmailLog.findOneAndUpdate(
    { dedupeKey, status: 'failed', attempts: { $lt: MAX_EMAIL_ATTEMPTS } },
    { $set: { status: 'queued', sentAt: log.sentAt, toHash: log.toHash }, $inc: { attempts: 1 }, $unset: { error: 1 } }
  ).lean();
  return Boolean(retry);
}

/** Renders a template and sends it through the provider. */
export async function sendEmail<K extends EmailTemplateKey>(key: K, to: string, data: EmailData[K], settings: StoredSettings, meta: SendMeta = {}): Promise<SendOutcome> {
  const log = { kind: meta.test ? `test:${key}` : key, userId: meta.userId, bookingId: meta.bookingId, orderId: meta.orderId, toHash: pepperHash(to.toLowerCase()), sentAt: new Date() };
  if (meta.dedupeKey && !(await claim(log, meta.dedupeKey))) return 'duplicate';
  const rendered = renderEmail(key, data, emailContext(settings));
  const msg: OutgoingEmail = { to, ...sender(settings), subject: meta.test ? `[Test] ${rendered.subject}` : rendered.subject, html: rendered.html, text: rendered.text, ...(meta.dedupeKey ? { idempotencyKey: meta.dedupeKey } : {}) };
  const record = (fields: Record<string, unknown>) =>
    (meta.dedupeKey ? EmailLog.updateOne({ dedupeKey: meta.dedupeKey }, { $set: fields }) : EmailLog.create({ ...log, ...fields })).catch(() => undefined);
  try {
    const { id } = await (transport ?? providerFor())(msg);
    await record({ providerId: id, status: 'sent' });
    return 'sent';
  } catch (e) {
    const error = e instanceof Error ? scrubText(e.message, 60) : 'unknown';
    logLine('error', 'email.failed', { kind: key, error });
    await record({ status: 'failed', error });
    return 'failed';
  }
}

/** Renders a template and sends it; true when the provider accepted it. */
export async function sendTemplate<K extends EmailTemplateKey>(key: K, to: string, data: EmailData[K], settings: StoredSettings, meta: SendMeta = {}): Promise<boolean> {
  return (await sendEmail(key, to, data, settings, meta)) === 'sent';
}

/** The app's public origin for links in emails (APP_URL; required in production). */
export function appUrl(req: Request): string {
  return env().APP_URL ?? new URL(req.url).origin;
}

/**
 * Runs work after the response is sent when Next allows it (`after()`), so a slow email can't
 * reveal by timing whether an account exists; outside a Next request (tests, scripts) it runs now.
 */
export async function afterResponse(fn: () => Promise<unknown>): Promise<void> {
  try {
    const { after } = await import('next/server');
    after(fn);
  } catch {
    await fn();
  }
}
