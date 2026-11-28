/*
 * npm run db:restore-drill
 *
 * B8 local restore drill (docs/backend/database-hardening.md §6): proves the backup → restore →
 * verify procedure end to end without touching Atlas. Starts a throwaway replica set, seeds it,
 * builds indexes and validators, fingerprints it, takes a `mongodump` archive, restores it with
 * `mongorestore` into a second, empty replica set, then runs `db:verify-restore` there twice:
 *   with the DATA_ENCRYPTION_KEY kept apart from the backup → every check passes;
 *   with any other key → the encrypted-values check fails (the archive alone reveals nothing).
 * Needs mongodump/mongorestore (MongoDB Database Tools) on PATH. Writes the timings and results to
 * .data/restore-drill/<date>.json for the drill log in database-hardening.md §6.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const DB = 'tbv_drill';
const work = mkdtempSync(join(tmpdir(), 'tbv-drill-'));
const archive = join(work, 'backup.archive.gz');
const key = randomBytes(32).toString('base64');
const baseEnv: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'development', HASH_PEPPER: randomBytes(24).toString('base64'), DATA_ENCRYPTION_KEY: key, SEED_PASSWORD: randomBytes(12).toString('base64') + 'A1!' };

// Never the *Sync forms: the in-memory mongod processes log into pipes this process must keep draining.
const run = promisify(execFile);
const tsx = async (script: string, uri: string, args: string[] = [], env: Record<string, string> = {}) =>
  (await run('npx', ['tsx', '--conditions=react-server', `scripts/${script}`, ...args], { env: { ...baseEnv, MONGODB_URI: uri, ...env }, maxBuffer: 16 * 1024 * 1024 })).stdout;

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const r = await fn();
  return [r, Date.now() - t];
}

async function main() {
  const source = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const target = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const sourceUri = source.getUri(DB);
  const targetUri = target.getUri(DB);
  const steps: Record<string, number> = {};
  try {
    [, steps.seedMs] = await timed(() => tsx('seed.ts', sourceUri, ['--reset']));
    [, steps.indexesMs] = await timed(() => tsx('db-indexes.ts', sourceUri));
    const fingerprint = await tsx('verify-restore.ts', sourceUri, ['--fingerprint']);
    const fpFile = join(work, 'fingerprint.json');
    writeFileSync(fpFile, fingerprint);
    const before = await tsx('verify-restore.ts', sourceUri);

    [, steps.dumpMs] = await timed(() => run('mongodump', [`--uri=${sourceUri}`, `--archive=${archive}`, '--gzip', '--quiet']));
    [, steps.restoreMs] = await timed(() => run('mongorestore', [`--uri=${targetUri}`, `--archive=${archive}`, '--gzip', '--drop', '--quiet']));
    const [after, verifyMs] = await timed(() => tsx('verify-restore.ts', targetUri, ['--expect', fpFile]));
    steps.verifyMs = verifyMs;

    let wrongKeyFailed = false;
    let wrongKey = '';
    try {
      await tsx('verify-restore.ts', targetUri, [], { DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64') });
    } catch (e) {
      wrongKeyFailed = true;
      wrongKey = String((e as { stdout?: string }).stdout ?? '');
    }
    if (!wrongKeyFailed || !/✗ encrypted values open/.test(wrongKey)) throw new Error('A restore verified without the right DATA_ENCRYPTION_KEY: the drill expected that check to fail.');

    const counts = Object.fromEntries(Object.entries(JSON.parse(fingerprint) as Record<string, { count: number }>).map(([k, v]) => [k, v.count]));
    const report = {
      at: new Date().toISOString(),
      kind: 'local mongodump/mongorestore drill',
      archiveBytes: statSync(archive).size,
      steps,
      restoreToVerifiedMs: steps.restoreMs! + steps.verifyMs!,
      counts,
      sourceChecks: before.trim().split('\n'),
      restoredChecks: after.trim().split('\n'),
      wrongKeyRefused: true,
    };
    mkdirSync('.data/restore-drill', { recursive: true });
    const out = join('.data/restore-drill', `${report.at.slice(0, 10)}.json`);
    writeFileSync(out, JSON.stringify(report, null, 2));
    console.log(after.trim());
    console.log(`Wrong key: encrypted values refused to open, as they should.`);
    console.log(`Drill passed: ${Object.values(counts).reduce((a, b) => a + b, 0)} documents in ${Object.keys(counts).length} collections; dump ${steps.dumpMs} ms, restore ${steps.restoreMs} ms, verify ${steps.verifyMs} ms. Report: ${out}`);
  } finally {
    await Promise.all([source.stop(), target.stop()]);
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e: unknown) => {
  const err = e as { message?: string; stdout?: string; stderr?: string };
  console.error(err.message ?? e);
  if (err.stdout) console.error(err.stdout);
  if (err.stderr) console.error(err.stderr);
  process.exitCode = 1;
});
