import type { NotificationType, WhatsAppLanguage } from './constants';

/*
 * The WhatsApp message templates (docs/whatsapp/templates.md). A message the business starts must
 * be a template Meta approved; all of these are UTILITY: about one booking or order the customer
 * made, never promotional (Meta re-categorises promotional wording as MARKETING, which costs more
 * and needs marketing consent).
 *
 * Rules checked by templates.test.ts: positional {{1}}…{{n}} in order, no variable at the very
 * start or end of the body, body ≤ 1024 characters, a sample for every variable. Values are
 * cleaned by `cleanParam` (Meta refuses line breaks, tabs and runs of spaces in a value) and kept
 * short. The store name is written into the text when the template is submitted (`STORE`).
 */

export const TEMPLATE_CATEGORY = 'UTILITY';
/** Replaced by the store name when the template is submitted (scripts/whatsapp-templates.ts). */
export const STORE = '{store}';
export const TEMPLATE_FOOTER = 'Reply STOP to stop these messages';

/** Every value a template can carry, already formatted (money and days in the store's format). */
export interface MessageValues {
  customerName: string;
  reference: string;
  items: string;
  pickupDate: string;
  returnDate: string;
  total: string;
  paid: string;
  balanceDue: string;
  deposit: string;
  lateFeePerDay: string;
  daysLate: string;
  lateFeesSoFar: string;
  totalDueNow: string;
  supportPhone: string;
  amount: string;
  paidOn: string;
  lateFees: string;
  damageCharges: string;
  depositRefunded: string;
  finalBalance: string;
  refund: string;
}
export type MessageKey = keyof MessageValues;

export interface TemplateDef {
  type: NotificationType;
  /** Meta's template name (Settings › WhatsApp can map a type to another name). */
  name: string;
  /** DOCUMENT: the bill PDF is the header. */
  header: 'DOCUMENT' | 'NONE';
  /** {{1}}…{{n}} in this order. */
  params: MessageKey[];
  /** Body text per language; `en` ships, other languages are added with their approved text. */
  body: Partial<Record<WhatsAppLanguage, string>> & { en: string };
}

export const NOTIFICATION_TEMPLATES: Record<NotificationType, TemplateDef> = {
  rental_bill: {
    type: 'rental_bill',
    name: 'bv_rental_bill',
    header: 'DOCUMENT',
    params: ['customerName', 'reference', 'items', 'pickupDate', 'returnDate', 'total', 'paid', 'balanceDue', 'deposit', 'lateFeePerDay'],
    body: {
      en: `Hi {{1}}, thank you for choosing ${STORE}. Your booking {{2}} is confirmed.\n\nItems: {{3}}\nPickup: {{4}}\nReturn by: {{5}}\nTotal: {{6}}\nPaid: {{7}}\nBalance due: {{8}}\nRefundable security deposit: {{9}}\n\nLate returns are charged {{10}} per day. Your bill is attached.`,
    },
  },
  sale_bill: {
    type: 'sale_bill',
    name: 'bv_sale_bill',
    header: 'DOCUMENT',
    params: ['customerName', 'reference', 'total', 'paid'],
    body: { en: `Hi {{1}}, thank you for shopping at ${STORE}. Order {{2}}.\n\nTotal: {{3}}\nPaid: {{4}}\n\nYour bill is attached.` },
  },
  pickup_reminder: {
    type: 'pickup_reminder',
    name: 'bv_pickup_reminder',
    header: 'NONE',
    params: ['customerName', 'reference', 'pickupDate', 'items', 'balanceDue'],
    body: { en: `Hi {{1}}, your booking {{2}} is ready for pickup on {{3}}.\n\nItems: {{4}}\nBalance due: {{5}}\n\nPlease bring your ID proof.` },
  },
  return_reminder: {
    type: 'return_reminder',
    name: 'bv_return_reminder',
    header: 'NONE',
    params: ['customerName', 'reference', 'returnDate', 'balanceDue', 'lateFeePerDay', 'deposit'],
    body: {
      en: `Hi {{1}}, your rental {{2}} is due back on {{3}}.\n\nBalance due: {{4}}\nLate returns are charged {{5}} per day.\n\nYour refundable deposit of {{6}} is returned after inspection.`,
    },
  },
  overdue_reminder: {
    type: 'overdue_reminder',
    name: 'bv_overdue_reminder',
    header: 'NONE',
    params: ['customerName', 'reference', 'returnDate', 'daysLate', 'lateFeePerDay', 'lateFeesSoFar', 'totalDueNow', 'supportPhone'],
    body: {
      en: `Hi {{1}}, your rental {{2}} was due on {{3}} and is now {{4}} days late.\n\nLate fee: {{5}} per day\nLate fees so far: {{6}}\nTotal due now: {{7}}\n\nPlease return the items soon or call us on {{8}} for help.`,
    },
  },
  payment_received: {
    type: 'payment_received',
    name: 'bv_payment_received',
    header: 'NONE',
    params: ['customerName', 'amount', 'reference', 'paidOn', 'balanceDue'],
    body: { en: `Hi {{1}}, we have received {{2}} for booking {{3}} on {{4}}.\n\nBalance due: {{5}}\n\nThank you.` },
  },
  return_completed: {
    type: 'return_completed',
    name: 'bv_return_completed',
    header: 'DOCUMENT',
    params: ['customerName', 'reference', 'lateFees', 'damageCharges', 'depositRefunded', 'finalBalance'],
    body: {
      en: `Hi {{1}}, thank you for returning booking {{2}}.\n\nLate fees: {{3}}\nDamage charges: {{4}}\nDeposit refunded: {{5}}\nFinal balance: {{6}}\n\nYour final bill is attached.`,
    },
  },
  booking_cancelled: {
    type: 'booking_cancelled',
    name: 'bv_booking_cancelled',
    header: 'NONE',
    params: ['customerName', 'reference', 'refund', 'supportPhone'],
    body: { en: `Hi {{1}}, your booking {{2}} has been cancelled.\n\nRefund: {{3}}\n\nIf this is unexpected, please call us on {{4}} for help.` },
  },
};

/** Sample values Meta reviews the templates with (and the Settings test message sends). */
export const SAMPLE_VALUES: MessageValues = {
  customerName: 'Ananya',
  reference: 'BK-2026-000142',
  items: 'Ivory lace gown, Pearl tiara and 2 more',
  pickupDate: '12 Dec 2026',
  returnDate: '15 Dec 2026',
  total: '₹25,000.00',
  paid: '₹10,000.00',
  balanceDue: '₹15,000.00',
  deposit: '₹20,000.00',
  lateFeePerDay: '₹500.00',
  daysLate: '3',
  lateFeesSoFar: '₹1,500.00',
  totalDueNow: '₹16,500.00',
  supportPhone: '+91 98201 23456',
  amount: '₹5,000.00',
  paidOn: '10 Dec 2026',
  lateFees: '₹1,000.00',
  damageCharges: '₹0.00',
  depositRefunded: '₹19,000.00',
  finalBalance: '₹0.00',
  refund: '₹10,000.00',
};

/** Longest value sent; long item lists are summarised before this. */
export const MAX_PARAM_LENGTH = 60;

/** Meta refuses line breaks, tabs and long runs of spaces inside a value; keep values short too. */
export function cleanParam(value: string, max = MAX_PARAM_LENGTH): string {
  const v = value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  const out = v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v;
  // An empty value is refused too.
  return out || '-';
}

/** "Ivory lace gown, Pearl tiara and 2 more" within MAX_PARAM_LENGTH. */
export function summariseItems(names: string[], max = MAX_PARAM_LENGTH): string {
  const list = names.map((n) => cleanParam(n, 40));
  for (let shown = Math.min(list.length, 2); shown >= 1; shown -= 1) {
    const rest = list.length - shown;
    const text = list.slice(0, shown).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
    if (text.length <= max) return text;
  }
  return cleanParam(list.length > 1 ? `${list[0]} and ${list.length - 1} more` : (list[0] ?? '-'), max);
}

/** The ordered values for a template, cleaned. */
export function templateParams(def: TemplateDef, values: Partial<MessageValues>): { key: MessageKey; value: string }[] {
  return def.params.map((key) => {
    const v = values[key];
    if (v === undefined) throw new Error(`Template ${def.name} needs a value for ${key}.`);
    return { key, value: cleanParam(v) };
  });
}

/** The body as the customer reads it, with values filled in (previews, the console provider, the docs). */
export function renderBody(def: TemplateDef, language: WhatsAppLanguage, values: Partial<MessageValues>, storeName: string): string {
  const body = (def.body[language] ?? def.body.en).replaceAll(STORE, storeName);
  const params = templateParams(def, values);
  return body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1]?.value ?? '');
}

/** The template name to send for a type (a Settings mapping wins). */
export const templateNameFor = (type: NotificationType, names?: Partial<Record<NotificationType, string>>) => names?.[type] || NOTIFICATION_TEMPLATES[type].name;
