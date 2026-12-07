/*
 * What a WhatsApp Cloud API error means for the outbox (docs/whatsapp/plan.md, error table checked
 * against Meta's error-codes page on 2026-12-04), and the plain words staff see for it.
 *   retry      Meta refused for now (rate limits, temporary outage): try again with backoff.
 *   config     the business must act (token, policy, billing, template): fail and alert the admin.
 *   recipient  this customer can't be reached this way: fail, no retry.
 *   permanent  the request itself is wrong: fail, no retry.
 * Pure and client-safe: the screens use failureText() for the stored code.
 */

export type MetaErrorClass = 'retry' | 'config' | 'recipient' | 'permanent';

const RETRY = new Set([130429, 131056, 131000, 131016, 2, 133004, 4, 80007]);
const CONFIG = new Set([190, 10, 200, 368, 131031, 131042, 131048, 131064, 132001, 132007, 132015, 132016]);
const RECIPIENT = new Set([131026, 131049, 131050, 130403]);

/** 131026: the number isn't on WhatsApp (or can't receive), so the customer is marked unreachable. */
export const UNREACHABLE_CODE = 131026;

export function classifyMetaError(httpStatus: number, code: number | undefined): MetaErrorClass {
  if (code !== undefined && RETRY.has(code)) return 'retry';
  if (code !== undefined && CONFIG.has(code)) return 'config';
  if (code !== undefined && RECIPIENT.has(code)) return 'recipient';
  if (httpStatus === 429 || httpStatus >= 500) return 'retry';
  if (httpStatus === 401 || httpStatus === 403) return 'config';
  return 'permanent';
}

/** Our own codes next to Meta's numeric ones. */
export const LOCAL_CODES = {
  unknownOutcome: 'unknown_outcome',
  notConfigured: 'not_configured',
  network: 'network',
  noDocument: 'no_document',
} as const;

/** One sentence for staff: what happened and what to do. */
export function failureText(code: string | undefined): string {
  switch (code) {
    case LOCAL_CODES.unknownOutcome:
      return 'The send timed out and may have reached the customer. Check with them before resending.';
    case LOCAL_CODES.notConfigured:
      return 'WhatsApp isn’t set up on this server yet. Ask the admin to finish the WhatsApp setup.';
    case LOCAL_CODES.network:
      return 'WhatsApp couldn’t be reached after several tries. Resend, or print the bill.';
    case LOCAL_CODES.noDocument:
      return 'The bill PDF couldn’t be made for this message. Print it instead, then resend.';
    case '131026':
      return 'This number isn’t on WhatsApp or can’t receive messages. Check the number with the customer.';
    case '131049':
      return 'WhatsApp held this message back to protect the customer’s inbox. Try again tomorrow, or print the bill.';
    case '131050':
    case '130403':
      return 'The customer has blocked or stopped messages from the store. Don’t resend.';
    case '130429':
    case '131056':
    case '80007':
    case '4':
      return 'WhatsApp is limiting how fast messages go out. It kept retrying; resend later.';
    case '132001':
      return 'The message template isn’t approved in this language yet. Check Settings › WhatsApp.';
    case '132007':
    case '132015':
    case '132016':
      return 'Meta paused or rejected this message template. Check Settings › WhatsApp.';
    case '190':
    case '10':
    case '200':
      return 'The WhatsApp access token needs attention. Ask the admin to check the WhatsApp setup.';
    case '131042':
      return 'Meta can’t charge the WhatsApp account. Ask the admin to check the payment method in Meta Business.';
    case '368':
    case '131031':
    case '131048':
    case '131064':
      return 'Meta has restricted the store’s WhatsApp account. Ask the admin to check Meta Business.';
    case undefined:
    case '':
      return 'WhatsApp couldn’t send this message.';
    default:
      return `WhatsApp couldn’t send this message (code ${code}).`;
  }
}
