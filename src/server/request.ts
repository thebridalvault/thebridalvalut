import 'server-only';
import { env } from './env';

/*
 * Client facts from a request. X-Forwarded-For is client-controlled unless a proxy in front
 * overwrites it (Vercel does), so it is read only with TRUST_PROXY=true; otherwise every client
 * reads as 'unknown' and per-IP limits become one shared bucket (safe, just coarse).
 */

export function getClientIp(req: Request): string {
  if (!env().TRUST_PROXY) return 'unknown';
  const first = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip')?.trim();
  // An IPv4/IPv6 literal only; anything else is noise or an injection attempt.
  return first && /^[0-9a-fA-F:.]{2,45}$/.test(first) ? first : 'unknown';
}

export function getUserAgent(req: Request): string | undefined {
  return req.headers.get('user-agent')?.slice(0, 300) || undefined;
}
