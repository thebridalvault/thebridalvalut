/*
 * In-memory auth that honours the AuthClient contract (types.ts), so the NextAuth
 * implementation can replace it without screen changes. See PROGRESS.md for the
 * function-by-function replacement list.
 *
 * Simulation switches (dev):
 *   ?mock=slow            2.5 s latency on every call
 *   ?mock=network-error   every call fails with NETWORK
 *   ?mock=server-error    every call fails with INTERNAL
 *   ?mock=needs-setup     no admin exists yet, so /setup is open
 * Flags combine (?mock=slow,needs-setup). The dev switcher can also pin them for the tab.
 */
import {
  acceptInviteSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  setupSchema,
  type AcceptInviteInput,
  type ForgotPasswordInput,
  type LoginInput,
  type ResetPasswordInput,
  type SetupInput,
} from '@/validators/auth';
import { MOCK_SESSION_COOKIE, decodeSession, encodeSession, isExpired } from './mock-cookie';
import type { AuthClient, AuthError, AuthResult, Role, Session, SessionUser, TokenInfo, TokenPurpose } from './types';

/* ---------- fixtures (dev only; shown in the dev switcher) ---------- */

export const MOCK_PASSWORD = 'Ivory-Lace-2026';
export const MOCK_SETUP_TOKEN = 'tbv-dev-setup-code-2026';

interface MockUser extends SessionUser {
  password: string | null;
  status: 'invited' | 'active' | 'deactivated';
}

interface MockToken {
  email: string;
  name: string;
  role: Role;
  purpose: TokenPurpose;
  expiresAt: number;
  usedAt?: number;
}

const HOUR = 3_600_000;
const SESSION_HOURS = 8;
export const LOCKOUT = { maxAttempts: 5, windowMs: 15 * 60_000, lockMs: 5 * 60_000 } as const;
const RESET_LIMIT = { max: 3, windowMs: 15 * 60_000 } as const;

function seed() {
  // Same ids, names and emails as the staff fixtures in src/services/mock/fixtures.ts (D-87).
  const users: MockUser[] = [
    { id: '6601b0000000000000000001', name: 'Meera Krishnan', email: 'owner@bridalvault.test', role: 'admin', status: 'active', password: MOCK_PASSWORD },
    { id: '6601b0000000000000000003', name: 'Priya Sharma', email: 'staff@bridalvault.test', role: 'staff', status: 'active', password: MOCK_PASSWORD },
    { id: '6601b0000000000000000006', name: 'Divya Menon', email: 'former@bridalvault.test', role: 'staff', status: 'deactivated', password: MOCK_PASSWORD },
    { id: '6601b0000000000000000007', name: 'Kavya Reddy', email: 'kavya@bridalvault.test', role: 'staff', status: 'invited', password: null },
  ];
  const now = Date.now();
  const tokens = new Map<string, MockToken>([
    ['invite-valid', { email: 'kavya@bridalvault.test', name: 'Kavya Reddy', role: 'staff', purpose: 'invite', expiresAt: now + 72 * HOUR }],
    ['invite-expired', { email: 'kavya@bridalvault.test', name: 'Kavya Reddy', role: 'staff', purpose: 'invite', expiresAt: now - HOUR }],
    ['invite-used', { email: 'staff@bridalvault.test', name: 'Priya Sharma', role: 'staff', purpose: 'invite', expiresAt: now + 72 * HOUR, usedAt: now - 2 * HOUR }],
    ['reset-valid', { email: 'staff@bridalvault.test', name: 'Priya Sharma', role: 'staff', purpose: 'reset', expiresAt: now + HOUR }],
    ['reset-expired', { email: 'staff@bridalvault.test', name: 'Priya Sharma', role: 'staff', purpose: 'reset', expiresAt: now - HOUR }],
    ['reset-used', { email: 'staff@bridalvault.test', name: 'Priya Sharma', role: 'staff', purpose: 'reset', expiresAt: now + HOUR, usedAt: now - 10 * 60_000 }],
  ]);
  return { users, tokens, setupCompleted: false, attempts: new Map<string, { count: number; firstAt: number; lockedUntil?: number }>(), resets: new Map<string, number[]>(), lastResetLink: null as string | null };
}

let db = seed();

/* ---------- simulation ---------- */

const FLAGS_KEY = 'tbv_mock_flags';
export type MockFlag = 'slow' | 'network-error' | 'server-error' | 'needs-setup';

/** Flags from the URL (?mock=…) plus any pinned for this tab by the dev switcher. */
export function mockFlags(): Set<MockFlag> {
  if (typeof window === 'undefined') return new Set();
  const fromUrl = new URLSearchParams(window.location.search).get('mock')?.split(',') ?? [];
  let pinned: string[] = [];
  try {
    pinned = JSON.parse(sessionStorage.getItem(FLAGS_KEY) ?? '[]') as string[];
  } catch {
    /* storage unavailable: URL flags only */
  }
  return new Set([...fromUrl, ...pinned].map((f) => f.trim()).filter(Boolean) as MockFlag[]);
}

export function pinnedMockFlags(): MockFlag[] {
  try {
    return typeof window === 'undefined' ? [] : (JSON.parse(sessionStorage.getItem(FLAGS_KEY) ?? '[]') as MockFlag[]);
  } catch {
    return [];
  }
}

export function pinMockFlags(flags: MockFlag[]) {
  try {
    sessionStorage.setItem(FLAGS_KEY, JSON.stringify(flags));
  } catch {
    /* ignore */
  }
}

async function simulate(): Promise<AuthError | null> {
  const flags = mockFlags();
  await new Promise((r) => setTimeout(r, flags.has('slow') ? 2500 : 450));
  if (flags.has('network-error')) return { code: 'NETWORK', message: 'We couldn’t reach the server. Check the connection and try again.' };
  if (flags.has('server-error')) return { code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.' };
  return null;
}

const fail = <T>(code: AuthError['code'], message: string, extra?: Partial<AuthError>): AuthResult<T> => ({ ok: false, error: { code, message, ...extra } });
const okResult = <T>(data: T): AuthResult<T> => ({ ok: true, data });

/* ---------- session cookie ---------- */

function writeSession(user: SessionUser, expires: Date): Session {
  const session: Session = { user: { id: user.id, name: user.name, email: user.email, role: user.role }, expires: expires.toISOString() };
  document.cookie = `${MOCK_SESSION_COOKIE}=${encodeSession(session)}; Path=/; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`;
  return session;
}

function readSession(): Session | null {
  const raw = document.cookie.split('; ').find((c) => c.startsWith(`${MOCK_SESSION_COOKIE}=`));
  return decodeSession(raw?.slice(MOCK_SESSION_COOKIE.length + 1));
}

function startSession(user: SessionUser) {
  return writeSession(user, new Date(Date.now() + SESSION_HOURS * HOUR));
}

/* ---------- helpers ---------- */

function invalid<T>(issues: { message: string }[]): AuthResult<T> {
  return fail('VALIDATION_FAILED', issues[0]?.message ?? 'Check the highlighted fields.');
}

function lookupToken(token: string, purpose: TokenPurpose): AuthResult<MockToken> {
  const t = db.tokens.get(token);
  if (!t || t.purpose !== purpose) return fail('INVITE_INVALID', 'This link isn’t valid.');
  if (t.usedAt) return fail('INVITE_USED', 'This link has already been used.');
  if (t.expiresAt <= Date.now()) return fail('INVITE_EXPIRED', 'This link has expired.');
  return okResult(t);
}

const toInfo = (t: MockToken): TokenInfo => ({ email: t.email, name: t.name, purpose: t.purpose, expiresAt: new Date(t.expiresAt).toISOString() });

/* ---------- the client ---------- */

export const mockAuth: AuthClient = {
  async getSession() {
    const s = readSession();
    return s && !isExpired(s) ? s : null;
  },

  async signIn(input: LoginInput) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    const parsed = loginSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    const { email, password } = parsed.data;

    const now = Date.now();
    let a = db.attempts.get(email);
    if (a && now - a.firstAt > LOCKOUT.windowMs && !(a.lockedUntil && a.lockedUntil > now)) a = undefined;
    if (a?.lockedUntil && a.lockedUntil > now) {
      return fail('RATE_LIMITED', 'Too many attempts.', { retryAfterSec: Math.ceil((a.lockedUntil - now) / 1000) });
    }

    const user = db.users.find((u) => u.email === email);
    if (user && user.status === 'active' && user.password === password) {
      db.attempts.delete(email);
      return okResult(startSession(user));
    }

    // Count failures per email whether or not the account exists (no enumeration).
    const next = { count: (a?.count ?? 0) + 1, firstAt: a?.firstAt ?? now, lockedUntil: undefined as number | undefined };
    if (next.count >= LOCKOUT.maxAttempts) next.lockedUntil = now + LOCKOUT.lockMs;
    db.attempts.set(email, next);
    if (next.lockedUntil) return fail('RATE_LIMITED', 'Too many attempts.', { retryAfterSec: LOCKOUT.lockMs / 1000 });
    return fail('INVALID_CREDENTIALS', 'That email and password don’t match an active account.');
  },

  async signOut() {
    document.cookie = `${MOCK_SESSION_COOKIE}=; Path=/; Max-Age=0`;
  },

  async getSetupStatus() {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    return okResult({ needsSetup: mockFlags().has('needs-setup') && !db.setupCompleted });
  },

  async setup(input: SetupInput) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    if (!mockFlags().has('needs-setup') || db.setupCompleted) return fail('SETUP_NOT_AVAILABLE', 'This store is already set up.');
    const parsed = setupSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    if (parsed.data.setupToken !== MOCK_SETUP_TOKEN) return fail('SETUP_TOKEN_INVALID', 'That setup code isn’t right.');
    const user: MockUser = { id: `u-${Date.now()}`, name: parsed.data.name, email: parsed.data.email, role: 'admin', status: 'active', password: parsed.data.password };
    db.users.push(user);
    db.setupCompleted = true;
    return okResult(startSession(user));
  },

  async getToken(token: string, purpose: TokenPurpose) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    const t = lookupToken(token, purpose);
    return t.ok ? okResult(toInfo(t.data)) : t;
  },

  async acceptInvite(token: string, input: AcceptInviteInput) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    const t = lookupToken(token, 'invite');
    if (!t.ok) return t;
    const parsed = acceptInviteSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    let user = db.users.find((u) => u.email === t.data.email);
    if (!user) {
      user = { id: `u-${Date.now()}`, email: t.data.email, name: parsed.data.name, role: t.data.role, status: 'active', password: null };
      db.users.push(user);
    }
    Object.assign(user, { name: parsed.data.name, password: parsed.data.password, status: 'active' as const });
    t.data.usedAt = Date.now();
    return okResult(startSession(user));
  },

  async requestReset(input: ForgotPasswordInput) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    const parsed = forgotPasswordSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    const { email } = parsed.data;
    const now = Date.now();
    const recent = (db.resets.get(email) ?? []).filter((t) => now - t < RESET_LIMIT.windowMs);
    if (recent.length >= RESET_LIMIT.max) {
      return fail('RATE_LIMITED', 'Too many requests.', { retryAfterSec: Math.ceil((recent[0]! + RESET_LIMIT.windowMs - now) / 1000) });
    }
    db.resets.set(email, [...recent, now]);
    const user = db.users.find((u) => u.email === email && u.status === 'active');
    if (user) {
      const token = `reset-${Math.random().toString(36).slice(2, 12)}`;
      db.tokens.set(token, { email, name: user.name, role: user.role, purpose: 'reset', expiresAt: now + HOUR });
      db.lastResetLink = `/reset-password/${token}`; // the "email" (dev switcher shows it)
    }
    return okResult({ sent: true as const });
  },

  async resetPassword(token: string, input: ResetPasswordInput) {
    const sim = await simulate();
    if (sim) return { ok: false, error: sim };
    const t = lookupToken(token, 'reset');
    if (!t.ok) return t;
    const parsed = resetPasswordSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    const user = db.users.find((u) => u.email === t.data.email);
    if (user) user.password = parsed.data.password;
    t.data.usedAt = Date.now();
    db.attempts.delete(t.data.email);
    return okResult({ email: t.data.email });
  },
};

/* ---------- dev controls (not part of the contract) ---------- */

export const mockControls = {
  /** Push the session expiry into the past; the session-expired modal follows. */
  expireSession() {
    const s = readSession();
    if (s) writeSession(s.user, new Date(Date.now() - 1000));
  },
  lastResetLink: () => db.lastResetLink,
  reset() {
    db = seed();
  },
};
