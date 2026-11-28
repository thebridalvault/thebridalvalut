/*
 * npm run db:roles [-- --format atlas|mongosh] [-- --db <name>]
 *
 * B8: prints the database roles built from the models (src/server/db-roles.ts,
 * docs/backend/database-hardening.md §3): bv_app (append-only collections get find + insert only)
 * and bv_migrate (indexes and validators). `atlas` (default) is the Admin API body for
 * POST /api/atlas/v2/groups/{groupId}/customDBRoles/roles, one per line; `mongosh` is createRole()
 * for a self-managed server or a local drill. Needs no database connection.
 */
import { appRole, atlasRole, migrateRole, mongoshRole } from '@/server/db-roles';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const db = arg('db') ?? process.env.MONGODB_DB ?? 'bridal_vault';
const roles = [appRole(db), migrateRole(db)];
if (arg('format') === 'mongosh') for (const r of roles) console.log(mongoshRole(r));
else for (const r of roles) console.log(JSON.stringify(atlasRole(r)));
