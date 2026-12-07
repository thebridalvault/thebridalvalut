import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { safeEqual } from '@/server/crypto';
import { env } from '@/server/env';
import { failures } from '@/server/errors';
import { handleWebhook, webhookSchema } from '@/server/notifications/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Meta's WhatsApp webhook (docs/whatsapp/plan.md §8, setup-guide.md step 6).
 *
 * GET: the subscription check. Meta sends hub.mode=subscribe, hub.verify_token and hub.challenge;
 * when the token matches WHATSAPP_WEBHOOK_VERIFY_TOKEN (constant time) the answer is the challenge
 * as plain text, otherwise 403.
 *
 * POST: status updates, customer replies and template status changes. apiRoute auth 'webhook'
 * checks X-Hub-Signature-256 (HMAC-SHA256 of the raw body with WHATSAPP_APP_SECRET, constant time)
 * before the body is parsed, and skips the browser Origin check: it is server to server, proven by
 * the signature. Small indexed updates, then 200; a database error answers 500 and Meta retries
 * (handling is idempotent). Meta batches up to 1000 updates, hence the larger body limit.
 */

const verifyQuery = z.object({
  'hub.mode': z.string().optional(),
  'hub.verify_token': z.string().max(200).optional(),
  'hub.challenge': z.string().max(200).optional(),
});

export const GET = apiRoute({ permission: 'public', auth: 'public', query: verifyQuery, rateLimit: { key: 'ip', limit: 30, windowSec: 60 * 60 } }, async ({ query }) => {
  const expected = env().WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const token = query['hub.verify_token'];
  if (!expected || query['hub.mode'] !== 'subscribe' || !token || !safeEqual(token, expected) || !query['hub.challenge']) throw failures.forbidden([]);
  return new Response(query['hub.challenge'], { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
});

export const POST = apiRoute(
  { permission: 'webhooks:whatsapp', auth: 'webhook', body: webhookSchema, maxBodyBytes: 3 * 1024 * 1024, rateLimit: { key: 'ip', limit: 1200, windowSec: 60 } },
  async ({ body }) => handleWebhook(body)
);
