import 'server-only';
import type { Collection, Document } from 'mongodb';
import { Customer } from '@/models/Customer';
import { WhatsAppInbound } from '@/models/WhatsAppInbound';
import { Wishlist } from '@/models/Wishlist';
import { ciphertextVersion, currentKeyVersion, decrypt, encrypt } from './crypto';
import { emailIndexOf, openField, openProofKey, openReply, phoneIndexOf, sealField, sealProofKey, sealReply } from './customer-pii';
import { phoneContext } from './wishlists';

/*
 * DATA_ENCRYPTION_KEY rotation (B8, docs/backend/key-rotation.md §2): re-seals every encrypted
 * field still on an older key with the current one and rewrites every blind index under the
 * current key. Run with the new key as DATA_ENCRYPTION_KEY (version n) and the old one as
 * DATA_ENCRYPTION_KEY_PREVIOUS (version n−1); the app keeps working throughout (reads open either,
 * lookups match either index).
 *
 * Resumable and idempotent: every record is checked, not selected by prefix, so a record some
 * other write left half-current is fixed too, and a record already current is a no-op. Each record
 * is one atomic update guarded on the exact values it read, so a concurrent edit wins and the
 * record is retried on the next pass (`changedMeanwhile`). Stop it at any point and run it again.
 * Uses the raw collections: no hooks, no timestamps, nothing else touched.
 */

export interface RotationReport {
  keyVersion: number;
  scanned: number;
  rotated: number;
  /** Lost a race with a normal edit; picked up by the next run. */
  changedMeanwhile: number;
  /** Couldn't be opened with either key (wrong key configured, or damaged): left as they are. */
  failed: number;
  /** Records still holding a value on an older key after the run (0 = DATA_ENCRYPTION_KEY_PREVIOUS can go). */
  remaining: number;
}

type Change = { filter: Document; set: Document };

const isString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** The update that makes one customer current, or null when it already is. Throws when a value won't open. */
function customerChange(doc: Document, version: number): Change | null {
  const id = String(doc._id);
  const filter: Document = { _id: doc._id };
  const set: Document = {};
  const guard = (field: string) => (filter[field] = doc[field] ?? { $exists: false });

  for (const field of ['phone', 'email', 'address'] as const) {
    const sealed = doc[`${field}Enc`];
    if (!isString(sealed)) continue;
    const plain = openField(id, field, sealed)!;
    if (ciphertextVersion(sealed) !== version) {
      guard(`${field}Enc`);
      set[`${field}Enc`] = sealField(id, field, plain);
    }
    // The indexes are the HMAC of the plaintext under the current key, whatever they hold now.
    const indexFields = field === 'phone' ? ['phoneIndex', 'legacyPhoneIndex'] : field === 'email' ? ['emailIndex'] : [];
    const want = field === 'phone' ? phoneIndexOf(plain) : field === 'email' ? emailIndexOf(plain) : '';
    for (const f of indexFields) {
      if (isString(doc[f]) && doc[f] !== want) {
        guard(f);
        set[f] = want;
      }
    }
  }

  // A WhatsApp number other than the phone (docs/whatsapp/plan.md §7).
  const wa = doc.notifications?.whatsapp as Document | undefined;
  if (wa && isString(wa.phoneEnc)) {
    const plain = openField(id, 'whatsapp_phone', wa.phoneEnc)!;
    if (ciphertextVersion(wa.phoneEnc) !== version) {
      filter['notifications.whatsapp.phoneEnc'] = wa.phoneEnc;
      set['notifications.whatsapp.phoneEnc'] = sealField(id, 'whatsapp_phone', plain);
    }
    if (isString(wa.phoneIndex) && wa.phoneIndex !== phoneIndexOf(plain)) {
      filter['notifications.whatsapp.phoneIndex'] = wa.phoneIndex;
      set['notifications.whatsapp.phoneIndex'] = phoneIndexOf(plain);
    }
  }

  const proofs: Document[] = Array.isArray(doc.idProofs) ? doc.idProofs : [];
  if (proofs.some((p) => isString(p.storageKeyEnc) && ciphertextVersion(p.storageKeyEnc) !== version)) {
    filter.idProofs = proofs;
    set.idProofs = proofs.map((p) =>
      isString(p.storageKeyEnc) && ciphertextVersion(p.storageKeyEnc) !== version ? { ...p, storageKeyEnc: sealProofKey(id, String(p._id), openProofKey(id, String(p._id), p.storageKeyEnc)) } : p
    );
  }
  return Object.keys(set).length ? { filter, set } : null;
}

function wishlistChange(doc: Document, version: number): Change | null {
  if (!isString(doc.phoneEnc)) return null;
  const context = phoneContext(String(doc._id));
  const plain = decrypt(doc.phoneEnc, context);
  const filter: Document = { _id: doc._id };
  const set: Document = {};
  if (ciphertextVersion(doc.phoneEnc) !== version) {
    filter.phoneEnc = doc.phoneEnc;
    set.phoneEnc = encrypt(plain, context);
  }
  const want = phoneIndexOf(plain);
  if (isString(doc.phoneIndex) && doc.phoneIndex !== want) {
    filter.phoneIndex = doc.phoneIndex;
    set.phoneIndex = want;
  }
  return Object.keys(set).length ? { filter, set } : null;
}

function replyChange(doc: Document, version: number): Change | null {
  if (!isString(doc.textEnc) || !doc.customerId || ciphertextVersion(doc.textEnc) === version) return null;
  const customerId = String(doc.customerId);
  return { filter: { _id: doc._id, textEnc: doc.textEnc }, set: { textEnc: sealReply(customerId, doc.waMessageId, openReply(customerId, doc.waMessageId, doc.textEnc)) } };
}

const SEALED_CUSTOMER: Document = {
  $or: [{ phoneEnc: { $type: 'string' } }, { emailEnc: { $type: 'string' } }, { addressEnc: { $type: 'string' } }, { 'idProofs.storageKeyEnc': { $type: 'string' } }, { 'notifications.whatsapp.phoneEnc': { $type: 'string' } }],
};
const SEALED_WISHLIST: Document = { phoneEnc: { $type: 'string' } };
const SEALED_REPLY: Document = { textEnc: { $type: 'string' } };

const stale = (version: number) => ({ $type: 'string', $not: new RegExp(`^v${version}\\.`) });
const STALE_CUSTOMER = (v: number): Document => ({
  $or: [{ phoneEnc: stale(v) }, { emailEnc: stale(v) }, { addressEnc: stale(v) }, { idProofs: { $elemMatch: { storageKeyEnc: stale(v) } } }, { 'notifications.whatsapp.phoneEnc': stale(v) }],
});
const STALE_WISHLIST = (v: number): Document => ({ phoneEnc: stale(v) });
const STALE_REPLY = (v: number): Document => ({ textEnc: stale(v) });

/** Records holding a value not yet on the current key, across every collection that holds them. */
export async function staleRecordCount(): Promise<number> {
  const v = currentKeyVersion();
  const [c, w, r] = await Promise.all([Customer.collection.countDocuments(STALE_CUSTOMER(v)), Wishlist.collection.countDocuments(STALE_WISHLIST(v)), WhatsAppInbound.collection.countDocuments(STALE_REPLY(v))]);
  return c + w + r;
}

async function rotateCollection(
  coll: Collection,
  match: Document,
  change: (doc: Document, version: number) => Change | null,
  report: RotationReport,
  opts: { dryRun?: boolean; limit?: number; batchSize?: number; log?: (line: string) => void }
) {
  const cursor = coll.find(match).sort({ _id: 1 }).batchSize(opts.batchSize ?? 200);
  for await (const doc of cursor) {
    if (opts.limit !== undefined && report.rotated >= opts.limit) break;
    report.scanned += 1;
    let c: Change | null;
    try {
      c = change(doc, report.keyVersion);
    } catch {
      report.failed += 1;
      opts.log?.(`${coll.collectionName} ${String(doc._id)}: did not open with the configured keys`);
      continue;
    }
    if (!c) continue;
    if (opts.dryRun) {
      report.rotated += 1;
      continue;
    }
    const r = await coll.updateOne(c.filter, { $set: c.set });
    if (r.modifiedCount) report.rotated += 1;
    else report.changedMeanwhile += 1;
  }
}

export async function rotateDataKey(opts: { dryRun?: boolean; limit?: number; batchSize?: number; log?: (line: string) => void } = {}): Promise<RotationReport> {
  const report: RotationReport = { keyVersion: currentKeyVersion(), scanned: 0, rotated: 0, changedMeanwhile: 0, failed: 0, remaining: 0 };
  await rotateCollection(Customer.collection, SEALED_CUSTOMER, customerChange, report, opts);
  await rotateCollection(Wishlist.collection, SEALED_WISHLIST, wishlistChange, report, opts);
  await rotateCollection(WhatsAppInbound.collection, SEALED_REPLY, replyChange, report, opts);
  report.remaining = await staleRecordCount();
  return report;
}
