/* Customer constants shared by screens and validators. Zod-free (D-92). */

/** One phone number, one customer (D-125): the last 10 digits, so a typed country code doesn't matter. */
export const phoneKey = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10);

/**
 * A search for a whole phone number or email (B8, D-359): it travels in a POST body
 * (`POST /api/customers/search`), never in a URL, where proxies and platform request logs keep it.
 * Here, not in the validators, so the customers service doesn't put Zod in every page's bundle (D-92).
 */
export function isContactQuery(q: string): boolean {
  return q.includes('@') || (/^\+?[\d\s()-]+$/.test(q) && q.replace(/\D/g, '').length >= 7);
}

export const MEASUREMENT_FIELDS = [
  { key: 'bust', label: 'Bust' },
  { key: 'waist', label: 'Waist' },
  { key: 'hips', label: 'Hips' },
  { key: 'height', label: 'Height' },
] as const;
export type MeasurementKey = (typeof MEASUREMENT_FIELDS)[number]['key'];

/** Document types for ID proof uploads (D-153). Labels only; nothing is checked against them. */
export const ID_PROOF_KINDS = ['government_id', 'passport', 'driving_licence', 'other'] as const;
export type IdProofKind = (typeof ID_PROOF_KINDS)[number];

export const ID_PROOF_LABEL: Record<IdProofKind, string> = {
  government_id: 'Government photo ID',
  passport: 'Passport',
  driving_licence: 'Driving licence',
  other: 'Other document',
};

/**
 * ID proof files: JPG, PNG or PDF, up to 5 MB (D-153). B4 dropped WebP (the B4 prompt's list:
 * one image decoder fewer on private documents) and kept the contract's 5 MB (D-292).
 */
export const ID_PROOF_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export const ID_PROOF_MAX_BYTES = 5 * 1024 * 1024;
