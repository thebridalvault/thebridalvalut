import 'server-only';
import type { CommandFailedEvent, CommandStartedEvent, CommandSucceededEvent, MongoClient } from 'mongodb';
import mongoose, { type ClientSession, type Connection } from 'mongoose';
import { env, EnvError } from './env';
import { currentRequestId, currentTrace, log, type RequestTrace } from './log';

/*
 * One Mongoose connection per server instance, cached on globalThis so Next's dev reloads and
 * warm Vercel functions reuse it (D-236). Atlas must be a replica set: checkout and booking
 * transitions run in transactions (D-13).
 */

type Cache = { promise?: Promise<typeof mongoose> };
/** `app` is the running server (bv_app, checked for least privilege in production); `migrate` is `npm run db:indexes` (bv_migrate). */
export type DbPurpose = 'app' | 'migrate';
const g = globalThis as typeof globalThis & { __tbvMongo?: Cache };
const cache: Cache = (g.__tbvMongo ??= {});

mongoose.set('strictQuery', true);

export function connectDb(purpose: DbPurpose = 'app'): Promise<typeof mongoose> {
  if (!cache.promise) {
    const { MONGODB_URI, MONGODB_MIGRATE_URI, MONGODB_DB, MONGODB_SHARED_TIER, NODE_ENV } = env();
    const production = NODE_ENV === 'production';
    const uri = purpose === 'migrate' ? (MONGODB_MIGRATE_URI ?? MONGODB_URI) : MONGODB_URI;
    // D-379: production always signs in with SCRAM-SHA-256, so the driver never negotiates SHA-1 and the URI
    // doesn't have to say so. A URI without a user stays as it is, for assertLeastPrivilege to refuse.
    // D-380: a shared-tier cluster lets the driver negotiate (SCRAM-SHA-1 there), still over TLS.
    const scram = production && !MONGODB_SHARED_TIER && /^mongodb(\+srv)?:\/\/[^/@]+@/.test(uri);
    if (production && MONGODB_SHARED_TIER) log('warn', 'db.shared_tier', { purpose });
    cache.promise = mongoose
      .connect(uri, {
        ...(scram ? { authMechanism: 'SCRAM-SHA-256' as const } : {}),
        dbName: MONGODB_DB,
        // Production builds indexes and collections with `npm run db:indexes` (bv_migrate), never on boot:
        // bv_app holds no createIndex or createCollection grant (database-hardening.md §3).
        autoIndex: !production,
        autoCreate: !production || purpose === 'migrate',
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5_000,
        // Acknowledged by a majority, so a failover can't roll back a booking or a payment.
        writeConcern: { w: 'majority' },
        retryWrites: true,
        // B8: command timings for the slow-query alert (only names and durations are read).
        monitorCommands: true,
      })
      .then(async (m) => {
        watchSlowQueries(m.connection.getClient());
        if (production && purpose === 'app') await assertLeastPrivilege(m.connection, MONGODB_SHARED_TIER);
        return m;
      })
      .catch(async (e: unknown) => {
        if (e instanceof EnvError) await mongoose.disconnect().catch(() => undefined);
        cache.promise = undefined; // let the next request try again
        throw e;
      });
  }
  return cache.promise;
}

export async function disconnectDb() {
  if (cache.promise) await mongoose.disconnect();
  cache.promise = undefined;
}

/*
 * Slow commands (B8, monitoring.md §3): `db.slow_query` with the command, collection and time, and
 * the request that issued it. The command's filter and documents are never read.
 */
const QUIET_COMMANDS = new Set(['hello', 'ismaster', 'isMaster', 'ping', 'saslStart', 'saslContinue', 'endSessions']);

function watchSlowQueries(client: MongoClient) {
  const marked = client as MongoClient & { __tbvSlowWatch?: true };
  if (marked.__tbvSlowWatch) return;
  marked.__tbvSlowWatch = true;
  const started = new Map<number, { collection?: string; requestId?: string; trace?: RequestTrace }>();
  client.on('commandStarted', (e: CommandStartedEvent) => {
    if (QUIET_COMMANDS.has(e.commandName)) return;
    const target = (e.command as Record<string, unknown>)[e.commandName];
    started.set(e.requestId, { collection: typeof target === 'string' ? target : undefined, requestId: currentRequestId(), trace: currentTrace() });
  });
  const done = (e: CommandSucceededEvent | CommandFailedEvent) => {
    const s = started.get(e.requestId);
    if (!s) return;
    started.delete(e.requestId);
    if (e.duration >= env().SLOW_QUERY_MS) log('warn', 'db.slow_query', { command: e.commandName, collection: s.collection, ms: Math.round(e.duration), failed: 'failure' in e, requestId: s.requestId });
    // PERF_TRACE=1 (docs/performance): every command, and the request's running totals for Server-Timing.
    if (env().PERF_TRACE) log('info', 'perf.db', { command: e.commandName, collection: s.collection, ms: Math.round(e.duration), requestId: s.requestId });
    if (s.trace) {
      s.trace.db += 1;
      s.trace.dbMs += e.duration;
    }
  };
  client.on('commandSucceeded', done);
  client.on('commandFailed', done);
}

/**
 * Roles the running app must never connect with (database-hardening.md §3): cluster or
 * any-database roles, database ownership or administration, and plain readWrite (it could update
 * or delete audit rows and payments). The app's role is the custom bv_app.
 */
export const PRIVILEGED_DB_ROLES = new Set([
  'root',
  '__system',
  'atlasAdmin',
  'clusterAdmin',
  'clusterManager',
  'clusterMonitor',
  'hostManager',
  'backup',
  'restore',
  'enableSharding',
  'readWriteAnyDatabase',
  'readAnyDatabase',
  'dbAdminAnyDatabase',
  'userAdminAnyDatabase',
  'dbOwner',
  'dbAdmin',
  'userAdmin',
  'readWrite',
]);

/** `readWriteDb`: a shared-tier cluster has no custom roles, so plain readWrite on that one database is allowed (D-380). */
export function privilegedRoles(roles: { role: string; db: string }[], readWriteDb?: string): string[] {
  return roles.filter((r) => PRIVILEGED_DB_ROLES.has(r.role) && !(r.role === 'readWrite' && r.db === readWriteDb)).map((r) => `${r.role}@${r.db}`);
}

/** Production refuses to serve on a privileged or unauthenticated database user (fails closed: every API call answers 503). */
export async function assertLeastPrivilege(connection: Connection, sharedTier = false): Promise<void> {
  const status = (await connection.db!.admin().command({ connectionStatus: 1 })) as { authInfo?: { authenticatedUsers?: unknown[]; authenticatedUserRoles?: { role: string; db: string }[] } };
  const users = status.authInfo?.authenticatedUsers ?? [];
  const bad = privilegedRoles(status.authInfo?.authenticatedUserRoles ?? [], sharedTier ? connection.name : undefined);
  if (!users.length || bad.length) {
    log('error', 'db.privileged_user', { authenticated: users.length > 0, roles: bad });
    const want = sharedTier ? `a user with only readWrite@${connection.name}` : 'bv_app';
    throw new EnvError([users.length ? `MONGODB_URI: the app's database user holds ${bad.join(', ')}; connect as ${want}` : 'MONGODB_URI: the database accepted an unauthenticated connection']);
  }
}

/** Round trip to the primary, for GET /api/health. */
export async function pingDb(): Promise<void> {
  const m = await connectDb();
  await m.connection.db!.admin().command({ ping: 1 });
}

/**
 * Runs `fn` in a transaction (retried on transient errors by the driver). Everything that must
 * commit together goes through the session it receives: the change, payments, counters, audit.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const m = await connectDb();
  return m.connection.transaction(fn);
}
