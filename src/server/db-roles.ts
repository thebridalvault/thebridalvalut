import 'server-only';
import mongoose from 'mongoose';
import '@/models';
import { APPEND_ONLY_MODELS } from '@/models/_shared';

/*
 * Database users (B8, docs/backend/database-hardening.md §3), built from the registered models so a
 * new collection or a new append-only model can't be forgotten:
 *   bv_app      the running app: find, insert, update, remove on each collection, but only find and
 *               insert on the append-only ones (audit log, payments, receipts, return records);
 *               no index, collection or user management
 *   bv_migrate  the deploy step (`npm run db:indexes`): collections, indexes and validators only,
 *               no access to documents
 *   bv_reports  read only (the built-in `read` role)
 * `npm run db:roles` prints them for Atlas (Admin API or CLI) or mongosh.
 */

export interface Privilege {
  resource: { db: string; collection: string };
  actions: string[];
}

export interface RoleDefinition {
  role: string;
  privileges: Privilege[];
  roles: { role: string; db: string }[];
}

const APP_ACTIONS = ['find', 'insert', 'update', 'remove'];
const APPEND_ONLY_ACTIONS = ['find', 'insert'];
const MIGRATE_ACTIONS = ['listCollections', 'listIndexes', 'createCollection', 'createIndex', 'dropIndex', 'collMod'];

/** Every model's collection, with whether it is append-only. */
export function appCollections(): { collection: string; model: string; appendOnly: boolean }[] {
  return Object.values(mongoose.models)
    .map((m) => ({ collection: m.collection.collectionName, model: m.modelName, appendOnly: APPEND_ONLY_MODELS.has(m.modelName) }))
    .sort((a, b) => a.collection.localeCompare(b.collection));
}

export function appRole(db: string): RoleDefinition {
  return {
    role: 'bv_app',
    privileges: appCollections().map(({ collection, appendOnly }) => ({ resource: { db, collection }, actions: appendOnly ? APPEND_ONLY_ACTIONS : APP_ACTIONS })),
    roles: [],
  };
}

export function migrateRole(db: string): RoleDefinition {
  return { role: 'bv_migrate', privileges: [{ resource: { db, collection: '' }, actions: MIGRATE_ACTIONS }], roles: [] };
}

/* ---------- output formats ---------- */

const ATLAS_ACTION: Record<string, string> = {
  find: 'FIND',
  insert: 'INSERT',
  update: 'UPDATE',
  remove: 'REMOVE',
  listCollections: 'LIST_COLLECTIONS',
  listIndexes: 'LIST_INDEXES',
  createCollection: 'CREATE_COLLECTION',
  createIndex: 'CREATE_INDEX',
  dropIndex: 'DROP_INDEX',
  collMod: 'COLL_MOD',
};

/** Atlas Admin API v2 `POST /groups/{groupId}/customDBRoles/roles` body. */
export function atlasRole(def: RoleDefinition) {
  const byAction = new Map<string, Privilege['resource'][]>();
  for (const p of def.privileges) for (const a of p.actions) byAction.set(a, [...(byAction.get(a) ?? []), p.resource]);
  return {
    roleName: def.role,
    actions: [...byAction].map(([action, resources]) => ({ action: ATLAS_ACTION[action] ?? action.toUpperCase(), resources })),
    inheritedRoles: [],
  };
}

/** Self-managed MongoDB or a local drill: `db.getSiblingDB('admin').createRole(…)`. */
export function mongoshRole(def: RoleDefinition): string {
  return `db.getSiblingDB('admin').createRole(${JSON.stringify({ role: def.role, privileges: def.privileges, roles: def.roles }, null, 2)});`;
}
