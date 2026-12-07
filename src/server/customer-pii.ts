import 'server-only';
import { phoneKey } from '@/lib/customer-constants';
import { blindIndex, blindIndexes, decrypt, encrypt } from './crypto';

/*
 * Customer personal data at rest (B4, D-291). Each value is sealed with AES-256-GCM and the
 * context `customer:<id>:<field>` as AAD (the prompt's encrypt(value, customerId), narrowed to the
 * field), so a ciphertext moved to another customer or field fails to open instead of being read
 * as it. Lookups use blind indexes of the normalised value. Responses mask by default; the full
 * values leave only through GET /api/customers/[id]/contact (customers:read_pii, audited).
 */

/** whatsapp_phone: a WhatsApp number other than the phone (docs/whatsapp/plan.md §7). */
export type ContactField = 'phone' | 'email' | 'address' | 'whatsapp_phone';

const context = (customerId: string, field: string) => `customer:${customerId}:${field}`;

export const sealField = (customerId: string, field: ContactField, value: string) => encrypt(value, context(customerId, field));

export function openField(customerId: string, field: ContactField, sealed: string | null | undefined): string | undefined {
  return sealed ? decrypt(sealed, context(customerId, field)) : undefined;
}

/** A WhatsApp reply's text (WhatsAppInbound.textEnc), bound to the customer and the message. */
export const sealReply = (customerId: string, waMessageId: string, text: string) => encrypt(text, context(customerId, `reply:${waMessageId}`));
export const openReply = (customerId: string, waMessageId: string, sealed: string) => decrypt(sealed, context(customerId, `reply:${waMessageId}`));

export const sealProofKey = (customerId: string, proofId: string, key: string) => encrypt(key, context(customerId, `id_proof:${proofId}`));
export const openProofKey = (customerId: string, proofId: string, sealed: string) => decrypt(sealed, context(customerId, `id_proof:${proofId}`));

/** The last 10 digits (D-125), so "+91 98200 11111" and "098200 11111" are the same number. */
export const phoneIndexOf = (phone: string) => blindIndex(phoneKey(phone), 'customer.phone');
export const emailIndexOf = (email: string) => blindIndex(email.trim().toLowerCase(), 'customer.email');
/** For lookups: the index under the current key and, during a key rotation, the previous one (B8). Store only the *IndexOf forms. */
export const phoneIndexesOf = (phone: string) => blindIndexes(phoneKey(phone), 'customer.phone');
export const emailIndexesOf = (email: string) => blindIndexes(email.trim().toLowerCase(), 'customer.email');

/** "•••• 3456": the last four digits only. */
export function maskPhone(phone: string): string {
  return `•••• ${phone.replace(/\D/g, '').slice(-4)}`;
}

/** "a•••@gmail.com": the first letter and the domain. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${email[0]}•••${email.slice(at)}`;
}

export interface SealedContact {
  phoneEnc?: string;
  phoneIndex?: string;
  emailEnc?: string;
  emailIndex?: string;
  addressEnc?: string;
}

/**
 * The stored fields for new contact values. A field left undefined is untouched; an empty string
 * clears it (its key lands in `unset`). Changing the phone also drops a legacy duplicate index.
 */
export function sealContact(customerId: string, input: { phone?: string; email?: string; address?: string }): { set: SealedContact; unset: string[] } {
  const set: SealedContact = {};
  const unset: string[] = [];
  if (input.phone !== undefined) {
    if (input.phone) {
      set.phoneEnc = sealField(customerId, 'phone', input.phone);
      set.phoneIndex = phoneIndexOf(input.phone);
    } else unset.push('phoneEnc', 'phoneIndex');
    unset.push('legacyPhoneIndex');
  }
  if (input.email !== undefined) {
    if (input.email) {
      set.emailEnc = sealField(customerId, 'email', input.email);
      set.emailIndex = emailIndexOf(input.email);
    } else unset.push('emailEnc', 'emailIndex');
  }
  if (input.address !== undefined) {
    if (input.address) set.addressEnc = sealField(customerId, 'address', input.address);
    else unset.push('addressEnc');
  }
  return { set, unset };
}

/** Every plaintext or index field a customer can hold, for erasure and merges (WhatsApp consent goes with them). */
export const PII_FIELDS = ['phoneEnc', 'phoneIndex', 'legacyPhoneIndex', 'emailEnc', 'emailIndex', 'addressEnc', 'notifications'] as const;
