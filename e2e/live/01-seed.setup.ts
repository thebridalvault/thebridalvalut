import { execFileSync } from 'node:child_process';
import { test } from '../support';

/*
 * Loads the seed (scripts/seed.ts --reset) into this run's database, replacing the store the
 * bootstrap project set up. Same command as `npm run db:seed -- --reset`, without --env-file:
 * the runner's environment is the whole configuration (scripts/e2e/run.ts).
 */
test('seed the database', async () => {
  test.setTimeout(180_000);
  execFileSync('npx', ['tsx', '--conditions=react-server', 'scripts/seed.ts', '--reset'], { env: process.env, stdio: 'inherit' });
  // The dev server caches StoreSettings for 30 s (SETTINGS_CACHE_MS, src/server/settings.ts); the seed
  // replaced them, so let the copy read during bootstrap expire before anything depends on it.
  await new Promise((r) => setTimeout(r, 31_000));
});
