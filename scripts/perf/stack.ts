/*
 * npm run perf:stack [-- --skip-build] [-- --db-latency=72] [-- --dev]
 *
 * A production build on this machine, for page-speed measurements (docs/performance/README.md).
 * Production refuses plain http, an unauthenticated database and a database without TLS, so this
 * starts what it needs without changing the app:
 *   - a throwaway MongoDB replica set with auth (a readWrite user, as on a shared-tier cluster, D-380);
 *   - a TLS proxy in front of it that delays every packet by half of --db-latency (default 72 ms, the
 *     round trip measured from a laptop to the Atlas cluster in ap-south-1; use 2 for Vercel bom1);
 *   - `next build` + `next start` (port 3200) with PERF_TRACE=1 (Server-Timing, perf.db lines);
 *   - an https front door on https://localhost:3443 (APP_URL), which also stands in for Cloudinary's
 *     image CDN: /_next/image of a seeded photo is resized here with sharp.
 * The seed is loaded and every seeded user's first-sign-in flag cleared, then the admin and the staff
 * user sign in and a kiosk is paired; their cookies go to .data/perf/auth/*.json (Playwright format).
 * Server output goes to .data/perf/server.log. Runs until Ctrl-C. --dev runs `next dev` instead.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { connect as netConnect, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { createServer as createTlsServer } from 'node:tls';
import { MongoClient } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import sharp from 'sharp';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const DB_LATENCY_MS = Number(arg('db-latency') ?? 72);
const SKIP_BUILD = process.argv.includes('--skip-build');
const DEV = process.argv.includes('--dev');
const NEXT_PORT = 3200;
const HTTPS_PORT = 3443;
const ORIGIN = `https://localhost:${HTTPS_PORT}`;
const DIR = resolve('.data/perf');
const DB_NAME = 'tbv_perf';
const STORAGE = resolve('.data/storage');
mkdirSync(join(DIR, 'auth'), { recursive: true });

const secret = () => randomBytes(32).toString('base64');
const PASSWORD = `Perf-${randomBytes(9).toString('base64url')}-7a!`;
const USERS = { admin: 'owner@bridalvault.test', staff: 'staff@bridalvault.test' };

/* ---------- a self-signed certificate for localhost (the database proxy and the https front door) ---------- */
function certificate() {
  const key = join(DIR, 'localhost.key');
  const crt = join(DIR, 'localhost.crt');
  if (!existsSync(crt)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(crt), caFile: crt };
}

/* ---------- TLS + latency in front of mongod: every chunk waits half the round trip, in order ---------- */
function delayedPipe(from: Socket, to: Socket, ms: number) {
  const queue: { at: number; chunk: Buffer }[] = [];
  let timer: NodeJS.Timeout | null = null;
  const drain = () => {
    timer = null;
    const now = Date.now();
    while (queue.length && queue[0]!.at <= now) to.write(queue.shift()!.chunk);
    if (queue.length) timer = setTimeout(drain, queue[0]!.at - now);
  };
  from.on('data', (chunk: Buffer) => {
    queue.push({ at: Date.now() + ms, chunk });
    if (!timer) timer = setTimeout(drain, ms);
  });
  from.on('close', () => to.destroy());
  from.on('error', () => to.destroy());
}

function mongoProxy(target: number, tls: { key: Buffer; cert: Buffer }): Promise<number> {
  const half = DB_LATENCY_MS / 2;
  const server = createTlsServer(tls, (client) => {
    const upstream = netConnect(target, '127.0.0.1');
    delayedPipe(client, upstream, half);
    delayedPipe(upstream, client, half);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok((server.address() as { port: number }).port)));
}

/* ---------- https front door; resizes seeded photos the way an image CDN would ---------- */
const resized = new Map<string, Buffer>();
async function image(url: URL): Promise<Buffer | null> {
  const src = url.searchParams.get('url') ?? '';
  const m = /^\/api\/dev\/storage\/public\/(products\/[a-z0-9-]+\.webp)$/.exec(src);
  if (!m) return null;
  const w = Number(url.searchParams.get('w') ?? 640);
  const q = Number(url.searchParams.get('q') ?? 75);
  const id = `${m[1]}:${w}:${q}`;
  if (!resized.has(id)) resized.set(id, await sharp(readFileSync(join(STORAGE, 'public', m[1]!))).resize({ width: w, withoutEnlargement: true }).webp({ quality: q }).toBuffer());
  return resized.get(id)!;
}

function frontDoor(tls: { key: Buffer; cert: Buffer }) {
  const server = createHttpsServer(tls, (req, res) => {
    const url = new URL(req.url ?? '/', ORIGIN);
    if (url.pathname === '/_next/image') {
      image(url)
        .then((buf) => {
          if (!buf) return void res.writeHead(404).end();
          res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'content-length': buf.length }).end(buf);
        })
        .catch(() => res.writeHead(500).end());
      return;
    }
    const upstream = httpRequest(
      { host: '127.0.0.1', port: NEXT_PORT, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': `localhost:${HTTPS_PORT}` } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      }
    );
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  // WebSockets (next dev's hot reload: Turbopack's client waits for it before hydrating) pass straight through.
  server.on('upgrade', (req, socket, head) => {
    const upstream = netConnect(NEXT_PORT, '127.0.0.1', () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(req.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)];
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  return new Promise<void>((ok) => server.listen(HTTPS_PORT, ok));
}

/* ---------- helpers ---------- */
function run(cmd: string, args: string[], env: Record<string, string | undefined>, log?: string): Promise<void> {
  return new Promise((ok, fail) => {
    const child = spawn(cmd, args, { env: env as NodeJS.ProcessEnv, stdio: log ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
    if (log) {
      const out = createWriteStream(log);
      child.stdout!.pipe(out);
      child.stderr!.pipe(out);
    }
    child.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`${cmd} ${args.join(' ')} exited with ${code}${log ? ` (see ${log})` : ''}`))));
  });
}

async function waitFor(url: string, ms = 120_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not answer within ${ms / 1000} s`);
}

type Cookie = { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite: 'Lax' | 'Strict' | 'None' };
const jar = new Map<string, Map<string, Cookie>>();

async function call(who: string, method: string, path: string, body?: unknown) {
  const cookies = jar.get(who) ?? new Map<string, Cookie>();
  jar.set(who, cookies);
  const res = await fetch(`${ORIGIN}${path}`, {
    method,
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: [...cookies.values()].map((c) => `${c.name}=${c.value}`).join('; ') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const raw of res.headers.getSetCookie()) {
    const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
    const i = pair!.indexOf('=');
    const lower = attrs.map((a) => a.toLowerCase());
    const site = lower.find((a) => a.startsWith('samesite='))?.slice(9);
    cookies.set(pair!.slice(0, i), {
      name: pair!.slice(0, i),
      value: pair!.slice(i + 1),
      domain: 'localhost',
      path: '/',
      expires: -1,
      httpOnly: lower.includes('httponly'),
      secure: lower.includes('secure'),
      sameSite: site === 'strict' ? 'Strict' : site === 'none' ? 'None' : 'Lax',
    });
  }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const saveCookies = (who: string) => writeFileSync(join(DIR, 'auth', `${who}.json`), JSON.stringify({ cookies: [...(jar.get(who)?.values() ?? [])], origins: [] }, null, 2));

/* ---------- main ---------- */
async function main() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // this script's own fetches to the self-signed front door
  const tls = certificate();
  const appPwd = randomBytes(12).toString('hex');
  const rs = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
      auth: { enable: true, customRootName: 'root', customRootPwd: 'root-perf', extraUsers: [{ createUser: 'bv', pwd: appPwd, roles: [{ role: 'readWrite', db: DB_NAME }], database: DB_NAME }] },
    },
  });
  const mongodPort = Number(new URL(rs.getUri().replace('mongodb://', 'http://')).port);
  const rootUri = `mongodb://root:root-perf@127.0.0.1:${mongodPort}/${DB_NAME}?authSource=admin&directConnection=true`;
  const proxyPort = await mongoProxy(mongodPort, tls);
  const appUri = `mongodb://bv:${appPwd}@localhost:${proxyPort}/${DB_NAME}?tls=true&tlsCAFile=${encodeURIComponent(tls.caFile)}&directConnection=true&authSource=${DB_NAME}`;
  console.log(`[perf] mongod :${mongodPort}, TLS proxy :${proxyPort} (+${DB_LATENCY_MS} ms per round trip)`);

  const secrets = { AUTH_SECRET: secret(), DATA_ENCRYPTION_KEY: secret(), HASH_PEPPER: secret(), CRON_SECRET: secret() };
  // Nothing from .env* reaches the stack (Next skips those files when __NEXT_PROCESSED_ENV is set).
  // The server checks the database proxy's certificate itself (tlsCAFile); only this script skips checks.
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MONGODB_|CLOUDINARY_|RESEND_|EMAIL_|WHATSAPP_|NEXT_PUBLIC_|NODE_TLS_)/.test(k)));
  const base = { ...clean, __NEXT_PROCESSED_ENV: 'true', ...secrets };

  console.log('[perf] seeding…');
  await run('npx', ['tsx', '--conditions=react-server', 'scripts/seed.ts', `--allow-db=${DB_NAME}`], { ...base, NODE_ENV: 'development', MONGODB_URI: rootUri, SEED_PASSWORD: PASSWORD }, join(DIR, 'seed.log'));
  const client = await MongoClient.connect(rootUri);
  await client.db(DB_NAME).collection('users').updateMany({}, { $set: { passwordChangedAt: new Date() }, $unset: { passwordBreachedAt: '' } });
  const counts = Object.fromEntries(await Promise.all(['products', 'bookings', 'customers', 'orders', 'payments', 'auditlogs'].map(async (c) => [c, await client.db(DB_NAME).collection(c).estimatedDocumentCount()])));
  console.log('[perf] seeded', JSON.stringify(counts));
  await client.close();

  const serverEnv: Record<string, string | undefined> = {
    ...base,
    NEXT_DIST_DIR: DEV ? '.next/perf-dev' : '.next/perf',
    MONGODB_URI: appUri,
    MONGODB_SHARED_TIER: 'true',
    APP_URL: ORIGIN,
    TRUST_PROXY: 'false',
    PERF_TRACE: '1',
    // Production requires these; nothing here sends mail or uploads (no form is submitted).
    RESEND_API_KEY: 're_perf_placeholder',
    EMAIL_FROM_DOMAIN: 'example.test',
    CLOUDINARY_CLOUD_NAME: 'perfcloud',
    CLOUDINARY_API_KEY: 'perf',
    CLOUDINARY_API_SECRET: 'perf',
  };
  if (!DEV && !SKIP_BUILD) {
    console.log('[perf] next build…');
    await run('npx', ['next', 'build'], { ...serverEnv, NODE_ENV: 'production' }, join(DIR, 'build.log'));
  }
  // A dev cache left by an earlier run can put the browser in a reload loop (as in scripts/e2e/run.ts).
  if (DEV) rmSync('.next/perf-dev', { recursive: true, force: true });
  const children: ChildProcess[] = [];
  const server = spawn('npx', ['next', DEV ? 'dev' : 'start', '-p', String(NEXT_PORT)], { env: { ...serverEnv, NODE_ENV: DEV ? 'development' : 'production' } as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(server);
  const out = createWriteStream(join(DIR, 'server.log'));
  server.stdout!.pipe(out);
  server.stderr!.pipe(out);
  await frontDoor(tls);
  await waitFor(`http://127.0.0.1:${NEXT_PORT}/api/health`);

  await call('admin', 'POST', '/api/auth/login', { email: USERS.admin, password: PASSWORD });
  await call('staff', 'POST', '/api/auth/login', { email: USERS.staff, password: PASSWORD });
  await call('admin', 'POST', '/api/auth/step-up', { password: PASSWORD });
  const { pairingCode } = (await call('admin', 'POST', '/api/devices', { name: 'Perf tablet' })) as { pairingCode: string };
  await call('device', 'POST', '/api/devices/pair', { code: pairingCode });
  for (const who of ['admin', 'staff', 'device']) saveCookies(who);
  writeFileSync(join(DIR, 'stack.json'), JSON.stringify({ origin: ORIGIN, dbLatencyMs: DB_LATENCY_MS, mode: DEV ? 'dev' : 'production', startedAt: new Date().toISOString() }));
  console.log(`[perf] ready: ${ORIGIN} (${DEV ? 'next dev' : 'production build'}). Cookies in .data/perf/auth. Ctrl-C stops.`);

  const stop = async () => {
    for (const c of children) c.kill('SIGTERM');
    await rs.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  server.on('exit', (code) => {
    console.error(`[perf] next exited (${code}); see .data/perf/server.log`);
    void stop();
  });
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
