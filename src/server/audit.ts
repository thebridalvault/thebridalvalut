import 'server-only';
import type { ClientSession } from 'mongoose';
import { AuditLog } from '@/models/AuditLog';
import { auditActor, type Actor } from './actor';
import { pepperHash } from './crypto';
import { log } from './log';

/*
 * One AuditLog row per sensitive action (docs/backend/permissions.md §5, security.md §8),
 * written with the same session as the change so both commit or neither does. Personal data
 * and secrets never reach the log: known keys, and any key that reads like a secret
 * (password, token, pin, otp, cookie…), become "[redacted]" at any depth (data-model.md §4).
 */

/** Personal data and stored secrets, by exact key. */
const REDACTED_KEYS = new Set([
  'passwordHash',
  'token',
  'mfa',
  'secretEnc',
  'exitPin',
  'exitPinHash',
  'phone',
  'phoneKey',
  'email',
  'measurements',
  'measurementHistory',
  'idProofs',
  'storageKey',
  'recoveryCodes',
  'recoveryCodeHashes',
]);

/** A key is secret-looking when one of its words (camelCase, snake_case, kebab-case) is one of these. */
const SECRET_WORDS = new Set(['password', 'passwd', 'pass', 'secret', 'token', 'pin', 'otp', 'totp', 'mfa', 'cookie', 'authorization', 'credential', 'credentials', 'recovery', 'signature', 'salt', 'sid']);

/** Two-word secrets, matched on the key with separators removed (apiKey, private_key, accessKeyId). */
const SECRET_COMPOUNDS = ['apikey', 'privatekey', 'accesskey', 'secretkey', 'signingkey', 'encryptionkey'];

function looksSecret(key: string): boolean {
  if (REDACTED_KEYS.has(key)) return true;
  const flat = key.toLowerCase().replace(/[^a-z]/g, '');
  if (SECRET_COMPOUNDS.some((c) => flat.includes(c))) return true;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s_\-.]+/);
  return words.some((w) => SECRET_WORDS.has(w));
}

export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6) return '[truncated]';
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  // ObjectIds and other class instances: keep their string form.
  if (Object.getPrototypeOf(value) !== Object.prototype) return String(value);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = looksSecret(k) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

export interface AuditEntry {
  action: string;
  entity: string;
  /** Empty when there is no target row (e.g. a sign-in for an unknown email). */
  entityId?: string;
  outcome?: 'success' | 'failure' | 'denied';
  before?: unknown;
  after?: unknown;
  reason?: string;
  /** Extra context; redacted like before/after. */
  meta?: Record<string, unknown>;
}

export interface AuditOptions {
  session?: ClientSession;
  requestId?: string;
  at?: Date;
  /** Raw IP: stored only as pepperHash(ip). */
  ip?: string;
  userAgent?: string;
  /** Critical rows fail the request when they can't be written; the rest are best effort and only logged. */
  critical?: boolean;
}

export async function writeAudit(actor: Actor, entry: AuditEntry, opts: AuditOptions = {}): Promise<void> {
  const who = auditActor(actor);
  const row = {
    at: opts.at ?? new Date(),
    action: entry.action,
    outcome: entry.outcome ?? 'success',
    actorType: who.actorType,
    actorId: who.actorId,
    actorRole: actor.type === 'user' ? actor.role : undefined,
    entity: entry.entity,
    entityId: entry.entityId,
    before: entry.before === undefined ? undefined : redact(entry.before),
    after: entry.after === undefined ? undefined : redact(entry.after),
    reason: entry.reason?.slice(0, 500),
    ipHash: opts.ip && opts.ip !== 'unknown' ? pepperHash(opts.ip) : undefined,
    userAgent: opts.userAgent?.slice(0, 300),
    requestId: opts.requestId,
    meta: entry.meta === undefined ? undefined : redact(entry.meta),
  };
  // A row inside a transaction is always critical: its failure must abort the change with it.
  if (opts.critical || opts.session) {
    await AuditLog.create([row], { session: opts.session });
    return;
  }
  try {
    await AuditLog.create([row]);
  } catch (e) {
    log('error', 'audit.write_failed', { action: entry.action, error: e instanceof Error ? e.name : 'unknown' });
  }
}
