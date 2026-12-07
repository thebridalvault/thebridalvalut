import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';

/*
 * Phone numbers for WhatsApp (docs/whatsapp/plan.md §3). Customers' numbers are stored as typed
 * (often "98201 23456", no country code), and Meta prepends the BUSINESS number's country code to a
 * number sent without "+", which can deliver to the wrong person. So every send uses E.164 built
 * with the store's default country (Settings › WhatsApp), and a number that isn't a valid one for
 * that country is refused rather than guessed. Client-safe (the POS validates as staff type).
 */

/** "+919820123456", or null when it isn't a valid number. */
export function toE164(raw: string | null | undefined, defaultCountry: string): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!/^\+?[\d\s().-]{6,24}$/.test(cleaned)) return null;
  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry as CountryCode);
  return parsed?.isValid() ? parsed.number : null;
}

/** The last four digits, the only part of a number logs, rows and screens show. */
export const last4 = (phone: string) => phone.replace(/\D/g, '').slice(-4);

/** "•••• 3456" for a screen. */
export const maskedLast4 = (phone: string) => `•••• ${last4(phone)}`;
