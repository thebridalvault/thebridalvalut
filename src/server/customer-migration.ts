import 'server-only';
import type { Document, ObjectId } from 'mongodb';
import { Customer } from '@/models/Customer';
import { phoneIndexOf, emailIndexOf, sealField, sealProofKey } from './customer-pii';

/*
 * B4 migration (D-296): encrypts customer documents written before B4 in place. Plaintext
 * `phone`, `email`, `address`, the plaintext `phoneKey` (the last 10 digits are themselves a phone
 * number) and `idProofs[].storageKey` become `*Enc` ciphertext plus blind indexes, and the
 * plaintext fields are removed in the same atomic update.
 *
 * Idempotent: only documents that still hold a plaintext field match, and each update is guarded
 * on that, so a second run (or a revisit) changes nothing. Resumable: one document is one update,
 * so a crash leaves every finished document finished and the next run picks up the rest. Oldest
 * first, so when two records share a number (imports, the seed) the older one keeps the unique
 * `phoneIndex` and the newer gets `legacyPhoneIndex` (searchable, offered for merging).
 * Uses the raw collection because the B4 model no longer declares the plaintext fields.
 */

const PLAINTEXT: Document = {
  $or: [{ phone: { $exists: true } }, { email: { $exists: true } }, { address: { $exists: true } }, { phoneKey: { $exists: true } }, { 'idProofs.storageKey': { $exists: true } }],
};

export interface MigrationReport {
  /** Documents that still held plaintext when the run started. */
  pending: number;
  encrypted: number;
  /** Numbers already held by an older record, stored as legacyPhoneIndex. */
  legacyDuplicates: number;
  /** Documents something else finished first (a parallel run). */
  skipped: number;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function sealedFields(doc: Document): { set: Document; phoneIndex?: string } {
  const id = String(doc._id);
  const set: Document = {};
  const phone = str(doc.phone);
  const email = str(doc.email)?.toLowerCase();
  const address = str(doc.address);
  if (phone) set.phoneEnc = sealField(id, 'phone', phone);
  if (email) {
    set.emailEnc = sealField(id, 'email', email);
    set.emailIndex = emailIndexOf(email);
  }
  if (address) set.addressEnc = sealField(id, 'address', address);
  if (Array.isArray(doc.idProofs) && doc.idProofs.some((p: Document) => typeof p.storageKey === 'string')) {
    set.idProofs = doc.idProofs.map((p: Document) => {
      if (typeof p.storageKey !== 'string') return p;
      const { storageKey, ...rest } = p;
      return { ...rest, storageKeyEnc: sealProofKey(id, String(p._id), storageKey) };
    });
  }
  return { set, phoneIndex: phone ? phoneIndexOf(phone) : undefined };
}

export async function encryptLegacyCustomers(opts: { dryRun?: boolean; batchSize?: number; log?: (line: string) => void } = {}): Promise<MigrationReport> {
  const coll = Customer.collection;
  const report: MigrationReport = { pending: await coll.countDocuments(PLAINTEXT), encrypted: 0, legacyDuplicates: 0, skipped: 0 };
  if (opts.dryRun) return report;

  const cursor = coll.find(PLAINTEXT).sort({ createdAt: 1, _id: 1 }).batchSize(opts.batchSize ?? 200);
  for await (const doc of cursor) {
    const { set, phoneIndex } = sealedFields(doc);
    const unset = { phone: '', email: '', address: '', phoneKey: '' };
    let legacy = false;
    if (phoneIndex) {
      legacy = Boolean(await coll.findOne({ _id: { $ne: doc._id as ObjectId }, phoneIndex }, { projection: { _id: 1 } }));
      set[legacy ? 'legacyPhoneIndex' : 'phoneIndex'] = phoneIndex;
    }
    const write = () => coll.updateOne({ _id: doc._id, ...PLAINTEXT }, { $set: set, $unset: unset });
    let r;
    try {
      r = await write();
    } catch (e) {
      // A record created meanwhile took the number: this one becomes the legacy copy.
      if ((e as { code?: number }).code !== 11000 || !phoneIndex || legacy) throw e;
      delete set.phoneIndex;
      set.legacyPhoneIndex = phoneIndex;
      legacy = true;
      r = await write();
    }
    if (r.modifiedCount === 1) {
      report.encrypted += 1;
      if (legacy) report.legacyDuplicates += 1;
      if (report.encrypted % 500 === 0) opts.log?.(`encrypted ${report.encrypted} of ${report.pending}`);
    } else report.skipped += 1;
  }
  return report;
}

/** Documents that still hold any plaintext contact field or storage key (0 once migrated). */
export const plaintextCustomerCount = () => Customer.collection.countDocuments(PLAINTEXT);
