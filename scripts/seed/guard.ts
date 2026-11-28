/*
 * The seed's safety check (go-live, D-370). `npm run db:seed -- --reset` empties every collection,
 * so it must never reach production, whatever .env.local happens to hold. It refuses when:
 *   - NODE_ENV or VERCEL_ENV is production;
 *   - the URI signs in as one of the production database users (database-hardening.md §3);
 *   - the database is the production one (`bridal_vault`) or its name looks like production;
 *   - the name doesn't look like a development, staging or test database (fails closed), unless
 *     the caller typed that exact name with --allow-db=<name>. Nothing overrides the refusals above.
 * Checked before connecting (from the URI and MONGODB_DB) and again after (the server's answer).
 */

/** The production database name (database-hardening.md §3). */
export const PRODUCTION_DB = 'bridal_vault';
/** Atlas users that only exist on production and staging clusters; a seed never runs as them. */
export const PRODUCTION_USERS = ['bv_app', 'bv_migrate', 'bv_reports'] as const;
const LOOKS_PRODUCTION = /prod|production|live|main/i;
const LOOKS_SAFE = /dev|development|staging|stage|test|e2e|local|drill/i;

export interface SeedTarget {
  nodeEnv?: string;
  vercelEnv?: string;
  uri: string;
  /** MONGODB_DB, which wins over the URI's path (src/server/db.ts). */
  dbName?: string;
  /** --allow-db=<name>: the caller's typed confirmation for a name the allow-list doesn't know. */
  allowDb?: string;
}

/** The database a connection string names: MONGODB_DB, else the URI path, else the driver's default `test`. */
export function targetDbName(uri: string, dbName?: string): string {
  if (dbName) return dbName;
  const path = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/.exec(uri)?.[1] ?? '';
  return decodeURIComponent(path) || 'test';
}

function uriUser(uri: string): string | null {
  const m = /^mongodb(?:\+srv)?:\/\/([^:@/]+)(?::[^@/]*)?@/.exec(uri);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Why seeding this target is refused, or null when it may go ahead. */
export function seedRefusal(t: SeedTarget): string | null {
  if (t.nodeEnv === 'production') return 'NODE_ENV is production.';
  if (t.vercelEnv === 'production') return 'VERCEL_ENV is production.';
  const user = uriUser(t.uri);
  if (user && (PRODUCTION_USERS as readonly string[]).includes(user)) return `the connection signs in as ${user}, a production database user.`;
  const name = targetDbName(t.uri, t.dbName);
  if (name.toLowerCase() === PRODUCTION_DB) return `"${name}" is the production database name.`;
  if (LOOKS_PRODUCTION.test(name)) return `the database name "${name}" looks like production.`;
  if (!LOOKS_SAFE.test(name) && t.allowDb !== name) {
    return `"${name}" doesn't look like a development, staging or test database. Rename it (for example ${name}_dev), or confirm with --allow-db=${name}.`;
  }
  return null;
}

export function assertSeedAllowed(t: SeedTarget): void {
  const why = seedRefusal(t);
  if (why) throw new Error(`Refusing to seed: ${why}`);
}
