/*
 * npm run auth:revoke-sessions [-- --user <userId>]
 *
 * B8 runbooks (docs/backend/runbooks.md): signs everyone out (or one person with --user) on their
 * next request, by bumping sessionVersion and revoking their AuthSession rows in one transaction.
 * Audited as `session.revoke` (reason `incident`). Rotating AUTH_SECRET signs everyone out too;
 * this also covers sessions minted with a stolen secret before it was rotated.
 */
import '@/models';
import { connectDb, disconnectDb } from '@/server/db';
import { revokeSessionsForIncident } from '@/server/users';

async function main() {
  const i = process.argv.indexOf('--user');
  const userId = i > 0 ? process.argv[i + 1] : undefined;
  if (userId !== undefined && !/^[0-9a-f]{24}$/.test(userId)) throw new Error('--user takes a user id (24 hex characters).');
  await connectDb();
  console.log(JSON.stringify(await revokeSessionsForIncident({ userId })));
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
