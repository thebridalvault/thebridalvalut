import 'server-only';
import { env } from '../env';
import { consoleProvider } from './console-provider';
import { metaCloudProvider } from './meta-provider';
import type { MessagingProvider } from './provider';

/*
 * Which provider sends, and to whom (docs/whatsapp/plan.md §3):
 *   NOTIFICATIONS_PROVIDER=meta|console (default: meta in production, console elsewhere; console
 *   sends nothing, so it needs no allowlist).
 *   With meta, only a Vercel PRODUCTION deployment may message any customer. Everywhere else (preview,
 *   development, tests, a self-hosted copy) a number must be on WHATSAPP_TEST_ALLOWLIST, or the
 *   message is skipped as `skipped_not_allowed`. Failing safe means a staging database copied from
 *   production can never message a real customer.
 */

let override: MessagingProvider | null = null;

/** Tests install a fake provider. */
export function setProvider(p: MessagingProvider | null) {
  override = p;
}

export function getProvider(): MessagingProvider {
  if (override) return override;
  const e = env();
  const name = e.NOTIFICATIONS_PROVIDER ?? (e.NODE_ENV === 'production' ? 'meta' : 'console');
  return name === 'meta' ? metaCloudProvider() : consoleProvider();
}

/** May this E.164 number receive a customer message from this deployment? Only real sends are limited. */
export function recipientAllowed(e164: string, provider: MessagingProvider): boolean {
  if (provider.name !== 'meta') return true;
  const e = env();
  if (e.VERCEL_ENV === 'production' && e.NODE_ENV === 'production') return true;
  return e.WHATSAPP_TEST_ALLOWLIST.includes(e164);
}
