import 'server-only';
import { z } from 'zod';

/*
 * Server environment, validated once with Zod (data-model.md §4). Read it through env();
 * never read process.env elsewhere on the server. Secrets a phase doesn't use yet are
 * optional; production requires the ones B0 already relies on, and each later phase adds
 * its own to PRODUCTION_REQUIRED. Values never appear in errors or logs, only names.
 */

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'Must be 32 bytes, base64 (openssl rand -base64 32).');
const secret = z.string().min(32, 'Use at least 32 characters (openssl rand -base64 32).');
const flag = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** The app's public origin, e.g. https://pos.example.com. CSRF checks compare Origin with it; https in production. */
  APP_URL: z.url('Must be a full URL, e.g. https://pos.example.com.').transform((v) => new URL(v).origin).optional(),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'Must be a mongodb:// or mongodb+srv:// URI.'),
  /** Defaults to the database named in the URI. */
  MONGODB_DB: z.string().min(1).optional(),
  /**
   * B8: the bv_migrate user (indexes, validators), read only by `npm run db:indexes` in the deploy
   * step. Never set it in the app's own environment (database-hardening.md §3).
   */
  MONGODB_MIGRATE_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'Must be a mongodb:// or mongodb+srv:// URI.').optional(),
  /**
   * D-380 (owner): Atlas free/Flex clusters sign this user in with SCRAM-SHA-1 only and have no custom
   * roles. true allows SCRAM-SHA-1 (still over TLS) and a readWrite user on the app's own database.
   * Remove it after moving to a dedicated cluster with bv_app (database-hardening.md §3).
   */
  MONGODB_SHARED_TIER: flag.default(false),
  /** B8: a database command at least this slow logs db.slow_query (monitoring.md). */
  SLOW_QUERY_MS: z.coerce.number().int().min(1).default(500),
  /** B1: Auth.js JWT encryption key. */
  AUTH_SECRET: secret.optional(),
  /** One-time code for POST /api/setup while no Admin exists; unset turns setup off. */
  SETUP_TOKEN: secret.optional(),
  /** true only behind a proxy that overwrites X-Forwarded-For (Vercel does); otherwise client IPs read as 'unknown'. */
  TRUST_PROXY: flag.default(false),
  /** AES-256-GCM key for encrypted fields (D-241). */
  DATA_ENCRYPTION_KEY: base64Key32.optional(),
  /**
   * B8 key rotation (key-rotation.md §2): the current key's version (ciphertext `v<n>.…`), and the
   * key it replaced, kept only until `npm run db:rotate-data-key` reports nothing left on it.
   */
  DATA_ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).max(99).default(1),
  DATA_ENCRYPTION_KEY_PREVIOUS: base64Key32.optional(),
  /** Pepper for hashed IPs, rate-limit subjects and email-log recipients. */
  HASH_PEPPER: secret.optional(),
  /** Vercel Cron bearer token (D-236). */
  CRON_SECRET: secret.optional(),
  /** B2: Resend (D-240); invites, resets and password-change notices. Required in production. */
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM_DOMAIN: z.string().min(3).optional(),
  /**
   * WhatsApp Business Cloud API (D-320): staff invites also go out as an approved template
   * message. Optional: unset, the invite is emailed and the admin gets an "Open WhatsApp" button.
   */
  WHATSAPP_PHONE_NUMBER_ID: z.string().regex(/^\d{5,20}$/, 'The numeric phone number ID from Meta’s WhatsApp setup page.').optional(),
  /** A permanent System User token (whatsapp_business_messaging + whatsapp_business_management), never a 24-hour one. */
  WHATSAPP_ACCESS_TOKEN: z.string().min(20).optional(),
  /** The approved template's name and language; its body takes {{1}} name, {{2}} store name, {{3}} link. */
  WHATSAPP_INVITE_TEMPLATE: z.string().regex(/^[a-z0-9_]{1,512}$/).default('staff_invite'),
  WHATSAPP_TEMPLATE_LANG: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/).default('en'),
  /** Pinned Graph API version (docs/whatsapp/plan.md: v27.0 was current on 2026-12-04). Move it on purpose, after testing. */
  WHATSAPP_GRAPH_API_VERSION: z.string().regex(/^v\d{2,3}\.0$/, 'Like v27.0.').default('v27.0'),
  /**
   * Customer notifications on WhatsApp (docs/whatsapp). The business account (template submission
   * script), the app (resumable uploads for template samples), the app secret (webhook signatures)
   * and the token Meta sends back when it verifies the webhook URL.
   */
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().regex(/^\d{5,20}$/, 'The numeric WhatsApp Business Account ID.').optional(),
  WHATSAPP_APP_ID: z.string().regex(/^\d{5,20}$/, 'The numeric Meta app ID.').optional(),
  WHATSAPP_APP_SECRET: z.string().min(16).optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: secret.optional(),
  /** meta sends through the Cloud API; console only logs a masked preview. Default: meta in production, console elsewhere. */
  NOTIFICATIONS_PROVIDER: z.enum(['meta', 'console']).optional(),
  /**
   * Outside Vercel production, the only numbers that may receive a customer message: E.164,
   * comma-separated (+919876543210,+447700900123). Empty sends to nobody.
   */
  WHATSAPP_TEST_ALLOWLIST: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((x) => x.replace(/[\s()-]/g, '')).filter(Boolean))
    .pipe(z.array(z.string().regex(/^\+\d{8,15}$/, 'Use E.164 numbers like +919876543210, separated by commas.'))),
  /** Send `biz_opaque_callback_data` (our notification id) so a send that timed out can be matched from its status webhook. */
  WHATSAPP_CALLBACK_DATA: flag.default(true),
  /** Name the PDF in a template's document header. Off until a staging send shows Meta accepts it (docs/whatsapp/plan.md). */
  WHATSAPP_DOCUMENT_FILENAME: flag.default(false),
  /** Set by Vercel: production, preview or development. Only `production` may message numbers outside the allowlist. */
  VERCEL_ENV: z.enum(['production', 'preview', 'development']).optional(),
  /**
   * B3: Cloudinary (D-237, D-378). Product images are public (`upload` type, Cloudinary's CDN);
   * raw uploads (`tmp/`), booking photos, ID proofs and invoice PDFs are `authenticated`, read only
   * through short signed links. Unset outside production: a local folder stands in
   * (src/server/storage.ts, D-284).
   */
  CLOUDINARY_CLOUD_NAME: z.string().regex(/^[a-z0-9_-]+$/i, 'The cloud name from the Cloudinary dashboard.').optional(),
  CLOUDINARY_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  MAINTENANCE_MODE: z.enum(['0', '1']).optional(),
  /** Performance tracing (docs/performance): per-command `perf.db` log lines and a Server-Timing header on API answers. Leave unset in production. */
  PERF_TRACE: flag.default(false),
});

export type Env = z.infer<typeof schema>;

/** Grows phase by phase (docs/PROGRESS.md "Backend phases"). */
const PRODUCTION_REQUIRED = [
  'APP_URL',
  'AUTH_SECRET',
  'DATA_ENCRYPTION_KEY',
  'HASH_PEPPER',
  'CRON_SECRET',
  'RESEND_API_KEY',
  'EMAIL_FROM_DOMAIN',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
] as const satisfies readonly (keyof Env)[];

export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Server environment is invalid: ${problems.join('; ')}. See .env.example.`);
    this.name = 'EnvError';
  }
}

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) throw new EnvError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  if (parsed.data.NODE_ENV === 'production') {
    const problems: string[] = PRODUCTION_REQUIRED.filter((k) => !parsed.data[k]).map((k) => `${k}: required in production`);
    if (parsed.data.APP_URL && !parsed.data.APP_URL.startsWith('https://')) problems.push('APP_URL: must be https in production');
    const sharedTier = parsed.data.MONGODB_SHARED_TIER;
    problems.push(...mongoUriProblems('MONGODB_URI', parsed.data.MONGODB_URI, sharedTier));
    if (parsed.data.MONGODB_MIGRATE_URI) problems.push(...mongoUriProblems('MONGODB_MIGRATE_URI', parsed.data.MONGODB_MIGRATE_URI, sharedTier));
    if (parsed.data.DATA_ENCRYPTION_KEY_PREVIOUS && parsed.data.DATA_ENCRYPTION_KEY_PREVIOUS === parsed.data.DATA_ENCRYPTION_KEY) problems.push('DATA_ENCRYPTION_KEY_PREVIOUS: must differ from DATA_ENCRYPTION_KEY');
    if (parsed.data.DATA_ENCRYPTION_KEY_PREVIOUS && parsed.data.DATA_ENCRYPTION_KEY_VERSION < 2) problems.push('DATA_ENCRYPTION_KEY_VERSION: must be 2 or more while a previous key is set');
    // Go-live (D-374): Vercel's edge overwrites X-Forwarded-For, so per-IP limits need it; without it every client shares one bucket.
    if (process.env.VERCEL === '1' && !parsed.data.TRUST_PROXY) problems.push('TRUST_PROXY: must be true on Vercel (deployment.md §2)');
    if (problems.length) throw new EnvError(problems);
  }
  cached = parsed.data;
  return cached;
}

/**
 * B8 (database-hardening.md §4): production talks to Atlas over TLS with certificate checks on and
 * authenticates with SCRAM-SHA-256 (set by connectDb(), D-379). `mongodb+srv://` turns TLS on by default; nothing may turn it
 * off or skip the checks. Names the option, never the URI (it holds the password).
 */
export function mongoUriProblems(name: string, uri: string, sharedTier = false): string[] {
  const problems: string[] = [];
  const query = new URLSearchParams(uri.split('?')[1] ?? '');
  const opt = (k: string) => [...query.entries()].find(([key]) => key.toLowerCase() === k.toLowerCase())?.[1]?.toLowerCase();
  const tlsOn = opt('tls') ?? opt('ssl');
  if (tlsOn === 'false' || (!uri.startsWith('mongodb+srv://') && tlsOn !== 'true')) problems.push(`${name}: TLS must be on in production (mongodb+srv:// or tls=true)`);
  for (const k of ['tlsInsecure', 'tlsAllowInvalidCertificates', 'tlsAllowInvalidHostnames', 'tlsDisableOCSPEndpointCheck']) {
    if (opt(k) === 'true') problems.push(`${name}: ${k} must not be set in production`);
  }
  // connectDb() asks for SCRAM-SHA-256 itself (D-379), so the URI may leave it out but never ask for another.
  // A shared-tier cluster may also use SCRAM-SHA-1 (D-380).
  const mechanism = opt('authMechanism');
  const allowed = sharedTier ? ['scram-sha-256', 'scram-sha-1'] : ['scram-sha-256'];
  if (mechanism && !allowed.includes(mechanism)) problems.push(`${name}: authMechanism must be ${sharedTier ? 'SCRAM-SHA-256 or SCRAM-SHA-1' : 'SCRAM-SHA-256'} (or left out) in production`);
  return problems;
}

/** A setting a feature can't run without; names the variable, never its value. */
export function requireEnv<K extends keyof Env>(key: K): NonNullable<Env[K]> {
  const value = env()[key];
  if (value === undefined || value === null || value === '') throw new EnvError([`${String(key)}: not set`]);
  return value as NonNullable<Env[K]>;
}

/** Tests change process.env between cases. */
export function resetEnvCache() {
  cached = null;
}
