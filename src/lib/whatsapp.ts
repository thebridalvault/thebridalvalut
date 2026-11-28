/*
 * WhatsApp helpers shared by the server (Cloud API send) and the staff screen (the manual
 * "Open WhatsApp" fallback). Client-safe: no server imports.
 */

/** The digits WhatsApp wants: country code and number, no + or spaces ("+91 98201 23456" → "919820123456"). */
export const whatsappDigits = (phone: string) => phone.replace(/\D/g, '');

/** The invite as one message, for the manual fallback (the automatic send uses an approved template). */
export function inviteMessage({ name, storeName, url }: { name: string; storeName: string; url: string }) {
  return `Hi ${name}, you've been invited to join ${storeName}. Set your password here: ${url}\nThe link works once and expires soon.`;
}

/** A click-to-chat link that opens WhatsApp with the message filled in; the admin still presses send. */
export const whatsappChatUrl = (phone: string, text: string) => `https://wa.me/${whatsappDigits(phone)}?text=${encodeURIComponent(text)}`;
