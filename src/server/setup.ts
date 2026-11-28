import 'server-only';
import type { ClientSession } from 'mongoose';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { SystemFlag } from '@/models/SystemFlag';
import { User } from '@/models/User';
import type { SetupInput } from '@/validators/auth';
import type { AuditEntry } from './audit';
import { assertNotPwned } from './breached';
import { safeEqual } from './crypto';
import { withTransaction } from './db';
import { env } from './env';
import { ApiFailure } from './errors';
import { hashPassword } from './password';

/*
 * First-admin setup (POST /api/setup, docs/backend/security.md §13). Works only while
 * SETUP_TOKEN is set and no Admin exists; the token is compared in constant time. Race-safe:
 * the transaction inserts SystemFlag 'bootstrap' first, so parallel requests collide on that
 * _id and only one commits; any failure aborts the transaction, rolling the flag back with
 * everything else. The audit row is written in the same transaction (critical).
 */

const notAvailable = () => new ApiFailure('SETUP_NOT_AVAILABLE', 'This store is already set up.');

export async function setupAvailable(): Promise<boolean> {
  if (!env().SETUP_TOKEN) return false;
  const [flag, admin] = await Promise.all([SystemFlag.exists({ _id: 'bootstrap' }), User.exists({ role: 'admin' })]);
  return !flag && !admin;
}

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

export async function runSetup(input: SetupInput, audit: Audit): Promise<void> {
  const expected = env().SETUP_TOKEN;
  if (!expected || !(await setupAvailable())) throw notAvailable();
  if (!safeEqual(input.setupToken, expected)) {
    await audit({ action: 'setup', outcome: 'failure', entity: 'store', entityId: 'store', reason: 'bad_token' });
    throw new ApiFailure('SETUP_TOKEN_INVALID', 'That setup code isn’t right.');
  }

  await assertNotPwned(input.password);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  try {
    await withTransaction(async (session) => {
      await SystemFlag.create([{ _id: 'bootstrap', at: now }], { session });
      if (await User.exists({ role: 'admin' }).session(session)) throw notAvailable();
      const [admin] = await User.create([{ name: input.name, email: input.email, role: 'admin', status: 'active', passwordHash, passwordChangedAt: now }], { session });
      // Only the name is known at setup; Settings (B2) fills the rest of the document (D-261).
      await StoreSettingsModel.updateOne({ _id: 'store' }, { $set: { storeName: input.storeName } }, { upsert: true, session });
      await audit({ action: 'setup', entity: 'store', entityId: 'store', after: { storeName: input.storeName, adminId: String(admin!._id) } }, { session, critical: true });
    });
  } catch (e) {
    const err = e as { code?: number; keyPattern?: Record<string, unknown> };
    if (err.code === 11000) {
      // The email is taken (seeded data), or another request finished setup first (the flag).
      if (err.keyPattern?.email) throw new ApiFailure('DUPLICATE_EMAIL', 'That email is already in use.');
      throw notAvailable();
    }
    throw e;
  }
}
