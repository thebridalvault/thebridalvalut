/*
 * npm run go-live:check -- --url https://pos.example.com [--local]
 *
 * The automatic rows of the go-live checklist (docs/backend/go-live.md), read only. Prints one
 * line per check (PASS / FAIL / INFO) and a Markdown table to paste into go-live.md's log; exits 1
 * when anything fails. Over HTTP it never signs in and sends one setup attempt and one cross-site
 * POST at most, so it is safe against production.
 *
 * With MONGODB_URI set (the read-only bv_reports user, database-hardening.md §3) it also checks
 * the data: admins, leftover seed accounts, index drift and double bookings. It never writes.
 *
 * --local: against a development server (http, no HSTS); the https and production-only rows
 * are reported as INFO instead of failing.
 */
import mongoose from 'mongoose';
import '@/models';
import { User } from '@/models/User';
import { connectDb, disconnectDb } from '@/server/db';
import { findOverbookings } from '@/server/overbooking';

type Result = 'PASS' | 'FAIL' | 'INFO';
const rows: { check: string; result: Result; detail: string }[] = [];
const note = (check: string, result: Result, detail = '') => {
  rows.push({ check, result, detail });
  console.log(`${result.padEnd(4)}  ${check}${detail ? ` (${detail})` : ''}`);
};

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const local = process.argv.includes('--local');

async function http(base: string) {
  const url = (path: string) => new URL(path, base).toString();
  const prodOnly = (check: string, ok: boolean, detail: string) => note(check, ok ? 'PASS' : local ? 'INFO' : 'FAIL', detail);

  const health = await fetch(url('/api/health')).catch(() => null);
  note('GET /api/health answers ok', health?.ok && (await health.json().catch(() => ({})))?.ok === true ? 'PASS' : 'FAIL', health ? String(health.status) : 'unreachable');

  const status = (await (await fetch(url('/api/setup/status'))).json().catch(() => ({}))) as { needsSetup?: boolean };
  note('Setup is closed (first admin exists)', status.needsSetup === false ? 'PASS' : 'FAIL', `needsSetup=${String(status.needsSetup)}`);
  const setup = await fetch(url('/api/setup'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: new URL(base).origin },
    body: JSON.stringify({ setupToken: 'x'.repeat(40), storeName: 'go-live check', name: 'Go-live Check', email: 'go-live-check@example.invalid', password: 'Never-Used-1!x', confirm: 'Never-Used-1!x' }),
  });
  const setupCode = ((await setup.json().catch(() => ({}))) as { error?: { code?: string } }).error?.code;
  note('A second setup is refused', setupCode === 'SETUP_NOT_AVAILABLE' ? 'PASS' : 'FAIL', `${setup.status} ${setupCode ?? ''}`.trim());

  const cron = await fetch(url('/api/cron/daily'), { method: 'POST' });
  note('Cron refuses a call without CRON_SECRET', cron.status === 401 ? 'PASS' : 'FAIL', String(cron.status));
  // Customer WhatsApp (docs/whatsapp): the external scheduler's routes and Meta's webhook.
  for (const path of ['/api/cron/notifications', '/api/cron/reminders']) {
    const r = await fetch(url(path), { method: 'POST' });
    note(`${path} refuses a call without CRON_SECRET`, r.status === 401 ? 'PASS' : 'FAIL', String(r.status));
  }
  const unsigned = await fetch(url('/api/webhooks/whatsapp'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"entry":[]}' });
  note('The WhatsApp webhook refuses an unsigned POST', unsigned.status === 401 ? 'PASS' : 'FAIL', String(unsigned.status));
  const verify = await fetch(url('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1'));
  note('The WhatsApp webhook refuses a wrong verify token', verify.status === 403 ? 'PASS' : 'FAIL', String(verify.status));

  const csrf = await fetch(url('/api/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ email: 'nobody@example.invalid', password: 'x' }) });
  note('A cross-site POST is refused (CSRF)', csrf.status === 403 ? 'PASS' : 'FAIL', String(csrf.status));

  const cors = await fetch(url('/api/health'), { headers: { origin: 'https://evil.example' } });
  note('No CORS for other sites', !cors.headers.get('access-control-allow-origin') ? 'PASS' : 'FAIL', cors.headers.get('access-control-allow-origin') ?? 'none');

  for (const path of ['/api/dev/storage/public/x', '/dev/design-system']) {
    const r = await fetch(url(path), { redirect: 'manual' });
    prodOnly(`${path} is not served`, r.status === 404, String(r.status));
  }

  const page = await fetch(url('/login'));
  const h = page.headers;
  const hsts = Number(/max-age=(\d+)/.exec(h.get('strict-transport-security') ?? '')?.[1] ?? 0);
  prodOnly('HSTS for at least a year', hsts >= 31_536_000, h.get('strict-transport-security') ?? 'missing');
  const csp = h.get('content-security-policy') ?? '';
  note("CSP with a nonce and frame-ancestors 'none'", /'nonce-[^']+'/.test(csp) && csp.includes("frame-ancestors 'none'") ? 'PASS' : 'FAIL');
  prodOnly('CSP upgrades insecure requests', csp.includes('upgrade-insecure-requests'), '');
  note('nosniff and frame DENY', h.get('x-content-type-options') === 'nosniff' && h.get('x-frame-options') === 'DENY' ? 'PASS' : 'FAIL');
  note('No X-Powered-By', !h.get('x-powered-by') ? 'PASS' : 'FAIL');

  if (base.startsWith('https://')) {
    const plain = await fetch(base.replace(/^https:/, 'http:'), { redirect: 'manual' }).catch(() => null);
    note('http redirects to https', plain && plain.status >= 300 && plain.status < 400 && (plain.headers.get('location') ?? '').startsWith('https://') ? 'PASS' : 'FAIL', plain ? String(plain.status) : 'no answer');
  } else prodOnly('Served over https', false, base);
}

async function database() {
  await connectDb();
  const admins = await User.find({ role: 'admin', status: 'active' }, { passwordChangedAt: 1 }).lean();
  note('At least one active admin', admins.length > 0 ? 'PASS' : 'FAIL', String(admins.length));
  // Replaces "every admin has two-factor" (two-step sign-in is off by D-343, kept for go-live by D-376).
  const unchanged = admins.filter((a) => !a.passwordChangedAt).length;
  note('Every active admin has set their own password', unchanged === 0 ? 'PASS' : 'FAIL', `${unchanged} still on a first or seeded password`);
  const seeded = await User.countDocuments({ email: /@bridalvault\.test$/ });
  note('No seed accounts (@bridalvault.test)', seeded === 0 ? 'PASS' : local ? 'INFO' : 'FAIL', String(seeded));

  let drift = 0;
  for (const model of Object.values(mongoose.models)) {
    const d = await model.diffIndexes();
    drift += d.toCreate.length + d.toDrop.length;
  }
  note('Indexes match the models (npm run db:indexes ran)', drift === 0 ? 'PASS' : 'FAIL', `${drift} to create or drop`);

  const over = (await findOverbookings({})).filter((o) => o.kind === 'overbooked').length;
  note('No product booked beyond its stock', over === 0 ? 'PASS' : 'FAIL', String(over));
}

async function main() {
  const base = arg('url');
  if (!base) throw new Error('Pass --url https://your-app (and MONGODB_URI as bv_reports for the data checks).');
  console.log(`Go-live check against ${base} at ${new Date().toISOString()}\n`);
  await http(base);
  if (process.env.MONGODB_URI) await database();
  else note('Data checks', 'INFO', 'skipped: set MONGODB_URI (bv_reports) to run them');

  console.log('\n| Check | Result | Detail |\n|---|---|---|');
  for (const r of rows) console.log(`| ${r.check} | ${r.result} | ${r.detail} |`);
  if (rows.some((r) => r.result === 'FAIL')) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
