import 'server-only';
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import '@/models';
import { AuditLog } from '@/models/AuditLog';
import { Customer } from '@/models/Customer';
import { Wishlist } from '@/models/Wishlist';
import { decrypt } from './crypto';
import { openField, openProofKey } from './customer-pii';
import { findOverbookings } from './overbooking';
import { phoneContext } from './wishlists';

/*
 * Is a restored database whole and usable? (B8, docs/backend/database-hardening.md §6, the restore
 * drill). Read only, so bv_reports can run it against a restored cluster before traffic moves:
 * every collection and declared index is there (incl. the audit TTL), the bookings/payments
 * validators survived, every sealed value opens with the DATA_ENCRYPTION_KEY kept apart from the
 * backups, and no product is booked beyond its stock. The fingerprint (count + hash of ids per
 * collection) compares a restore with the source at the restore point.
 */

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

export type Fingerprint = Record<string, { count: number; ids: string }>;

export async function databaseFingerprint(): Promise<Fingerprint> {
  const out: Fingerprint = {};
  for (const m of Object.values(mongoose.models).sort((a, b) => a.collection.collectionName.localeCompare(b.collection.collectionName))) {
    const hash = createHash('sha256');
    let count = 0;
    for await (const d of m.collection.find({}, { projection: { _id: 1 } }).sort({ _id: 1 })) {
      hash.update(`${String(d._id)}\n`);
      count += 1;
    }
    out[m.collection.collectionName] = { count, ids: hash.digest('hex').slice(0, 16) };
  }
  return out;
}

/** Every value that must open does; counts failures without ever printing a value. */
async function sealedValuesOpen(): Promise<{ opened: number; failed: number }> {
  let opened = 0;
  let failed = 0;
  const attempt = (fn: () => unknown) => {
    try {
      fn();
      opened += 1;
    } catch {
      failed += 1;
    }
  };
  for await (const c of Customer.collection.find({}, { projection: { phoneEnc: 1, emailEnc: 1, addressEnc: 1, idProofs: 1 } })) {
    const id = String(c._id);
    for (const f of ['phone', 'email', 'address'] as const) if (typeof c[`${f}Enc`] === 'string') attempt(() => openField(id, f, c[`${f}Enc`]));
    for (const p of (c.idProofs ?? []) as { _id: unknown; storageKeyEnc?: string }[]) if (p.storageKeyEnc) attempt(() => openProofKey(id, String(p._id), p.storageKeyEnc!));
  }
  for await (const w of Wishlist.collection.find({ phoneEnc: { $type: 'string' } }, { projection: { phoneEnc: 1 } })) attempt(() => decrypt(w.phoneEnc, phoneContext(String(w._id))));
  return { opened, failed };
}

export async function verifyDatabase(opts: { expect?: Fingerprint } = {}): Promise<{ ok: boolean; checks: Check[] }> {
  const checks: Check[] = [];
  const db = mongoose.connection.db!;
  const present = new Map((await db.listCollections({}, { nameOnly: false }).toArray()).map((c) => [c.name, c as { name: string; options?: { validator?: unknown } }]));

  for (const m of Object.values(mongoose.models)) {
    const name = m.collection.collectionName;
    if (!present.has(name)) {
      checks.push({ name: `collection ${name}`, ok: false, detail: 'missing' });
      continue;
    }
    const diff = await m.diffIndexes();
    checks.push({ name: `indexes ${name}`, ok: diff.toCreate.length === 0, detail: diff.toCreate.length ? `missing ${JSON.stringify(diff.toCreate)}` : undefined });
  }
  for (const name of ['bookings', 'payments']) checks.push({ name: `validator ${name}`, ok: Boolean(present.get(name)?.options?.validator) });

  const ttl = (await AuditLog.collection.indexes()).find((i) => i.key && Object.keys(i.key).join() === 'at' && typeof i.expireAfterSeconds === 'number');
  checks.push({ name: 'audit log TTL', ok: Boolean(ttl), detail: ttl ? `${Math.round(ttl.expireAfterSeconds! / 86_400)} days` : 'missing' });

  const sealed = await sealedValuesOpen();
  checks.push({ name: 'encrypted values open with DATA_ENCRYPTION_KEY', ok: sealed.failed === 0, detail: `${sealed.opened} opened, ${sealed.failed} failed` });

  const over = (await findOverbookings({ from: '1970-01-01' })).filter((o) => o.kind === 'overbooked');
  checks.push({ name: 'no product booked beyond its stock', ok: over.length === 0, detail: over.length ? over.map((o) => `${o.sku ?? o.productId} ${o.day}: ${o.blocked}/${o.stockQty} (${o.bookingNumbers.join(', ')})`).join('; ') : undefined });

  if (opts.expect) {
    const now = await databaseFingerprint();
    for (const [name, want] of Object.entries(opts.expect)) {
      const got = now[name];
      checks.push({ name: `same documents ${name}`, ok: got?.count === want.count && got.ids === want.ids, detail: `${got?.count ?? 0} of ${want.count}` });
    }
  }
  return { ok: checks.every((c) => c.ok), checks };
}
