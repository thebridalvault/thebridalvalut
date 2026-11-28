/*
 * npm run e2e | npm run audit | npm run perf → this script → playwright test (D-371).
 *
 * The suite runs against the real backend. Locally and in CI this starts a throwaway single-node
 * replica set (transactions need one), makes fresh random secrets, and hands them to Playwright,
 * whose webServer starts `next dev` with them. The `bootstrap` project creates the first Admin on
 * the empty database through /setup, `seed` loads scripts/seed.ts, `auth` signs the seeded users
 * in (first sign-in password change) and pairs a kiosk; the flow and audit projects run after.
 *
 * Why `next dev` and not a production build: production needs an https APP_URL, Atlas-style TLS +
 * SCRAM, Cloudinary and Resend, and only accepts APP_URL as an Origin, so it can't serve http://localhost.
 * Development mode uses the local storage stand-in and the email outbox (.data/outbox) instead.
 * The production build is checked on staging: E2E_BASE=https://staging.example.com npm run e2e
 * (no database is started; bootstrap and seed are skipped; set E2E_SEED_PASSWORD and E2E_PASSWORD).
 *
 * Nothing from .env.local reaches the run: Next is told the env is already processed, and the seed
 * runs without --env-file, so a developer's real keys (Resend, Cloudinary) are never used by the tests.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const PORT = Number(process.env.E2E_PORT ?? 3100);
const staging = Boolean(process.env.E2E_BASE);
const secret = () => randomBytes(32).toString('base64');
/** Meets the password policy (12+, capital, number, special) and is never in a breach list. */
const password = (prefix: string) => `${prefix}-${randomBytes(9).toString('base64url')}-7a!`;

async function main() {
  const env: NodeJS.ProcessEnv = { ...process.env, E2E_RUNNER: '1', E2E_PORT: String(PORT) };
  let rs: MongoMemoryReplSet | null = null;

  if (staging) {
    for (const k of ['E2E_SEED_PASSWORD', 'E2E_PASSWORD']) if (!env[k]) throw new Error(`${k} is required with E2E_BASE (the staging seed password, and the one the suite sets on first sign-in).`);
  } else {
    // A fresh build folder every run: Turbopack's persistent dev cache, left over from an interrupted
    // run, can put the browser in a reload loop. Cold compiles are absorbed by the auth project's warm-up.
    rmSync('.next/e2e', { recursive: true, force: true });
    rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const seedPassword = password('Seed');
    Object.assign(env, {
      // Next skips .env* files when this is set; process.env is the whole configuration.
      __NEXT_PROCESSED_ENV: 'true',
      NODE_ENV: 'development',
      NEXT_DIST_DIR: '.next/e2e',
      MONGODB_URI: rs.getUri('tbv_e2e'),
      APP_URL: `http://localhost:${PORT}`,
      AUTH_SECRET: secret(),
      DATA_ENCRYPTION_KEY: secret(),
      HASH_PEPPER: secret(),
      CRON_SECRET: secret(),
      SETUP_TOKEN: secret(),
      TRUST_PROXY: 'false',
      SEED_PASSWORD: seedPassword,
      E2E_SEED_PASSWORD: seedPassword,
      E2E_PASSWORD: password('Vault'),
    });
    // Names a developer may have exported in the shell; the run must not send mail or touch real storage.
    for (const k of ['RESEND_API_KEY', 'EMAIL_FROM_DOMAIN', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'MONGODB_DB', 'MONGODB_MIGRATE_URI']) delete env[k];
  }

  const code = await new Promise<number>((resolve) => {
    const child = spawn('npx', ['playwright', 'test', ...process.argv.slice(2)], { env, stdio: 'inherit' });
    child.on('exit', (c, signal) => resolve(c ?? (signal ? 1 : 0)));
    for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => child.kill(s));
  });
  await rs?.stop();
  process.exit(code);
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
