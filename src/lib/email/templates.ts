import { formatDayLabel, formatInstant, type IsoDay } from '../day';
import type { EmailTemplateKey } from '../email-templates';
import { formatMoney } from '../money';
import { Button, Details, Items, layout, P, Small, Strong, html, type DetailRow, type EmailStoreInfo, type Html } from './layout';

/*
 * Email bodies (D-200). Each template is a pure function of its data and the store: it returns
 * the subject, the inbox preheader, the HTML and a plain-text part (sent together). The route
 * handlers build the data from the booking, order or user; the preview page uses SAMPLES.
 * Money is minor units, formatted with the store's currency; dates are store days.
 */

export interface EmailContext {
  store: EmailStoreInfo;
  currency: string;
  currencyMinorDigits: number;
  locale: string;
  timezone: string;
}

export interface RenderedEmail {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

export interface EmailItem {
  name: string;
  qty: number;
  mode: 'rent' | 'sale';
  startDate?: IsoDay;
  endDate?: IsoDay;
}

/** Late fee rule in words, from StoreSettings.rental.lateFee (OQ-09). */
export interface LateFeeWords {
  type: 'per_day_flat' | 'per_day_percent';
  value: number;
  graceDays: number;
}

export interface EmailData {
  'booking-confirmation': { customerName: string; bookingNumber: string; items: EmailItem[]; rentTotal: number; paid: number; balanceDue: number; balanceWhen: string; depositDue: number; depositPaid: number; termsVersion: number };
  'pickup-reminder': { customerName: string; bookingNumber: string; pickupDate: IsoDay; items: EmailItem[]; balanceDue: number; balanceWhen: string; depositDue: number };
  'return-reminder': { customerName: string; bookingNumber: string; returnDate: IsoDay; items: EmailItem[]; lateFee: LateFeeWords };
  'overdue-notice': { customerName: string; bookingNumber: string; returnDate: IsoDay; daysLate: number; items: EmailItem[]; lateFeeSoFar: number; lateFee: LateFeeWords };
  'thank-you': { customerName: string; reference: string; kind: 'rental' | 'sale'; reviewUrl?: string };
  /** D-335: the PDF is behind `url` (a link that works until `linkExpiresAt`), never attached. */
  invoice: { customerName: string; documentTitle: string; number: string; issuedAt: string; total: number; paid: number; balanceDue: number; depositHeld: number; url: string; linkExpiresAt: string };
  'booking-cancellation': { customerName: string; bookingNumber: string; items: EmailItem[]; refunds: { label: string; amount: number; method: string }[] };
  'staff-invite': { name: string; invitedBy: string; role: 'admin' | 'staff'; url: string; expiresAt: string };
  'password-reset': { name: string; url: string; expiresAt: string; sentByAdmin?: string };
  'password-changed': { name: string; changedAt: string; how: 'reset' | 'change'; loginUrl: string };
  /** D-344: someone without an account asked for one; `inviteUrl` opens Staff › Invite filled in. */
  'access-request': { adminName: string; name: string; email: string; message: string; requestedAt: string; inviteUrl: string };
  /** D-340: a sign-in from a browser and system this account hasn't used before. */
  'new-sign-in': { name: string; signedInAt: string; device: string; securityUrl: string };
}

function fmt(ctx: EmailContext) {
  const money = (minor: number) => formatMoney(minor, { currency: ctx.currency, minorDigits: ctx.currencyMinorDigits, locale: ctx.locale });
  const day = (d: IsoDay) => formatDayLabel(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, ctx.locale);
  const shortDay = (d: IsoDay) => formatDayLabel(d, { day: 'numeric', month: 'short' }, ctx.locale);
  const at = (iso: string) => formatInstant(iso, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }, ctx.locale, ctx.timezone);
  const date = (iso: string) => formatInstant(iso, { day: 'numeric', month: 'short', year: 'numeric' }, ctx.locale, ctx.timezone);
  return { money, day, shortDay, at, date };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

function itemList(items: EmailItem[], f: ReturnType<typeof fmt>) {
  return items.map((i) => ({
    name: i.qty > 1 ? `${i.qty} × ${i.name}` : i.name,
    tag: i.mode === 'rent' ? 'Rental' : 'Sale',
    detail: i.mode === 'rent' && i.startDate && i.endDate ? `${f.shortDay(i.startDate)} to ${f.shortDay(i.endDate)}` : undefined,
  }));
}

const textItems = (items: ReturnType<typeof itemList>) => items.map((i) => `- ${i.tag}: ${i.name}${i.detail ? ` (${i.detail})` : ''}`).join('\n');

function lateFeeText(rule: LateFeeWords, money: (n: number) => string) {
  const per = rule.type === 'per_day_flat' ? `${money(rule.value)} for each day late` : `${(rule.value / 100).toLocaleString()}% of the rental price for each day late`;
  return rule.graceDays > 0 ? `${per}, after ${rule.graceDays} grace ${rule.graceDays === 1 ? 'day' : 'days'}` : per;
}

/** Turns [label, value] pairs into aligned plain-text lines. */
const textRows = (rows: DetailRow[]) => rows.map(([l, v]) => `${l}: ${v}`).join('\n');

type Template<K extends EmailTemplateKey> = (data: EmailData[K], ctx: EmailContext) => RenderedEmail;

function build(ctx: EmailContext, parts: { subject: string; preheader: string; heading: string; body: Html[]; text: string[]; footnote: string }): RenderedEmail {
  const s = ctx.store;
  return {
    subject: parts.subject,
    preheader: parts.preheader,
    html: layout({ store: s, subject: parts.subject, preheader: parts.preheader, heading: parts.heading, body: parts.body, footnote: parts.footnote }),
    text: [parts.heading, '', ...parts.text, '', '—', s.storeName, s.address, `${s.phone} · ${s.email}`, '', parts.footnote].join('\n'),
  };
}

const CUSTOMER_FOOTNOTE = 'You’re getting this email about your booking or purchase. Reply to it, or call us, with any question.';

const bookingConfirmation: Template<'booking-confirmation'> = (d, ctx) => {
  const f = fmt(ctx);
  const items = itemList(d.items, f);
  const start = d.items.reduce<IsoDay | undefined>((m, i) => (i.startDate && (!m || i.startDate < m) ? i.startDate : m), undefined);
  const end = d.items.reduce<IsoDay | undefined>((m, i) => (i.endDate && (!m || i.endDate > m) ? i.endDate : m), undefined);
  const money: DetailRow[] = [
    ['Rent', f.money(d.rentTotal)],
    ['Paid so far', f.money(d.paid)],
    d.balanceDue > 0 ? [`Balance due ${d.balanceWhen}`, f.money(d.balanceDue), 'strong'] : ['Rent paid in full', f.money(0), 'strong'],
  ];
  const deposit: [string, string][] = d.depositDue > 0 ? [['Security deposit (refundable)', d.depositPaid >= d.depositDue ? `${f.money(d.depositPaid)} paid` : `${f.money(d.depositDue)} due at pickup`]] : [];
  return build(ctx, {
    subject: `Your booking ${d.bookingNumber} is confirmed`,
    preheader: start ? `Pickup ${f.day(start)}. Your items are reserved for you.` : 'Your items are reserved for you.',
    heading: 'Your booking is confirmed',
    body: [
      P(`Dear ${firstName(d.customerName)}, thank you for booking with ${ctx.store.storeName}. These pieces are now reserved for you, and nobody else can book them for your dates.`),
      Details([['Booking', d.bookingNumber], ...(start ? [['Pickup', f.day(start)] as [string, string]] : []), ...(end ? [['Return by', f.day(end)] as [string, string]] : [])], 'Your dates'),
      Items(items),
      Details([...money, ...deposit], 'Payment'),
      P('Please bring a photo ID when you collect. We check it before handing over any outfit.'),
      Small(`You accepted our rental terms (version ${d.termsVersion}) at booking. They’re printed on your receipt.`),
    ],
    text: [
      `Dear ${firstName(d.customerName)}, thank you for booking with ${ctx.store.storeName}. These pieces are now reserved for you.`,
      '',
      textRows([['Booking', d.bookingNumber], ...(start ? [['Pickup', f.day(start)] as [string, string]] : []), ...(end ? [['Return by', f.day(end)] as [string, string]] : [])]),
      '',
      textItems(items),
      '',
      textRows([...money, ...deposit]),
      '',
      'Please bring a photo ID when you collect.',
      `Rental terms version ${d.termsVersion}.`,
    ],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const pickupReminder: Template<'pickup-reminder'> = (d, ctx) => {
  const f = fmt(ctx);
  const items = itemList(d.items, f);
  const bring: DetailRow[] = [
    ...(d.balanceDue > 0 ? [[`Balance due ${d.balanceWhen}`, f.money(d.balanceDue)] as [string, string]] : []),
    ...(d.depositDue > 0 ? [['Security deposit (refundable)', f.money(d.depositDue)] as [string, string]] : []),
  ];
  return build(ctx, {
    subject: `See you on ${f.day(d.pickupDate)}: pickup for ${d.bookingNumber}`,
    preheader: `Your outfit is ready for pickup on ${f.day(d.pickupDate)}. Bring a photo ID.`,
    heading: 'Your pickup is in two days',
    body: [
      P(html(`Dear ${firstName(d.customerName)}, your pieces are being prepared. Pickup is on ${Strong(f.day(d.pickupDate)).__html}.`)),
      Items(items),
      ...(bring.length ? [Details(bring, 'Please bring')] : []),
      P('Bring a photo ID: we check it before handing over any outfit. If you need to change the day, call us as soon as you can.'),
    ],
    text: [`Dear ${firstName(d.customerName)}, pickup is on ${f.day(d.pickupDate)} (booking ${d.bookingNumber}).`, '', textItems(items), '', ...(bring.length ? ['Please bring:', textRows(bring), ''] : []), 'Bring a photo ID. Call us to change the day.'],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const returnReminder: Template<'return-reminder'> = (d, ctx) => {
  const f = fmt(ctx);
  const items = itemList(d.items, f);
  const late = lateFeeText(d.lateFee, f.money);
  return build(ctx, {
    subject: `Return due tomorrow: ${d.bookingNumber}`,
    preheader: `Please bring your rental back by ${f.day(d.returnDate)}.`,
    heading: 'Your return is due tomorrow',
    body: [
      P(html(`Dear ${firstName(d.customerName)}, we hope the day was wonderful. Please bring these pieces back by ${Strong(f.day(d.returnDate)).__html}.`)),
      Items(items),
      P('Please don’t wash, iron or alter them. Cleaning is included. Your deposit is refunded once we’ve checked them.'),
      Small(`Late returns are charged ${late}.`),
    ],
    text: [`Dear ${firstName(d.customerName)}, please bring these back by ${f.day(d.returnDate)} (booking ${d.bookingNumber}).`, '', textItems(items), '', 'Please don’t wash, iron or alter them. Your deposit is refunded once we’ve checked them.', `Late returns are charged ${late}.`],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const overdueNotice: Template<'overdue-notice'> = (d, ctx) => {
  const f = fmt(ctx);
  const items = itemList(d.items, f);
  const late = lateFeeText(d.lateFee, f.money);
  return build(ctx, {
    subject: `Overdue: please return ${d.bookingNumber}`,
    preheader: `Your rental was due back on ${f.day(d.returnDate)}.`,
    heading: 'Your rental is overdue',
    body: [
      P(html(`Dear ${firstName(d.customerName)}, these pieces were due back on ${Strong(f.day(d.returnDate)).__html} and haven’t reached us yet. Someone else may be waiting for them, so please bring them in as soon as you can.`)),
      Items(items),
      Details([['Days late', String(d.daysLate)], ['Late fee so far', f.money(d.lateFeeSoFar), 'strong']], 'Late fee'),
      Small(`Late returns are charged ${late}, usually taken from your deposit. If you’ve already returned them, thank you, and please ignore this email.`),
    ],
    text: [`Dear ${firstName(d.customerName)}, booking ${d.bookingNumber} was due back on ${f.day(d.returnDate)}. Please bring it in as soon as you can.`, '', textItems(items), '', `Days late: ${d.daysLate}`, `Late fee so far: ${f.money(d.lateFeeSoFar)}`, `Late returns are charged ${late}.`],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const thankYou: Template<'thank-you'> = (d, ctx) => {
  const what = d.kind === 'rental' ? 'your rental' : 'your purchase';
  return build(ctx, {
    subject: `Thank you from ${ctx.store.storeName}`,
    preheader: d.reviewUrl ? 'Two minutes to tell others about your visit?' : 'We’d love to hear how it went.',
    heading: 'Thank you',
    body: [
      P(`Dear ${firstName(d.customerName)}, thank you for choosing ${ctx.store.storeName} for ${what} (${d.reference}). It was a joy to be part of your celebration.`),
      ...(d.reviewUrl
        ? [P('If you have two minutes, a short review helps others find us.'), Button('Write a review', d.reviewUrl)]
        : [P('We’d love to hear how it went. Just reply to this email, and tell us anything we could do better.')]),
    ],
    text: [`Dear ${firstName(d.customerName)}, thank you for choosing ${ctx.store.storeName} for ${what} (${d.reference}).`, '', d.reviewUrl ? `If you have two minutes, a short review helps others find us: ${d.reviewUrl}` : 'We’d love to hear how it went. Just reply to this email.'],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const invoice: Template<'invoice'> = (d, ctx) => {
  const f = fmt(ctx);
  const rows: DetailRow[] = [
    ['Number', d.number],
    ['Date', f.date(d.issuedAt)],
    ['Total', f.money(d.total)],
    ['Paid', f.money(d.paid)],
    d.balanceDue > 0 ? ['Balance due', f.money(d.balanceDue), 'strong'] : ['Paid in full', f.money(0), 'strong'],
    ...(d.depositHeld > 0 ? [['Security deposit held (refundable)', f.money(d.depositHeld)] as [string, string]] : []),
  ];
  const doc = d.documentTitle.toLowerCase();
  return build(ctx, {
    subject: `Your ${doc} ${d.number} from ${ctx.store.storeName}`,
    preheader: `Open your ${doc} as a PDF. The link works until ${f.date(d.linkExpiresAt)}.`,
    heading: `Your ${doc}`,
    body: [
      P(`Dear ${firstName(d.customerName)}, here is your ${doc}. Please keep a copy for returns, refunds and your deposit.`),
      Details(rows, d.documentTitle),
      Button(`Open the ${doc} (PDF)`, d.url),
      Small(`The link works until ${f.date(d.linkExpiresAt)}. After that, reply to this email and we’ll send a new one.`),
    ],
    text: [`Dear ${firstName(d.customerName)}, here is your ${doc}.`, '', textRows(rows), '', `Open the PDF: ${d.url}`, `The link works until ${f.date(d.linkExpiresAt)}.`],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const cancellation: Template<'booking-cancellation'> = (d, ctx) => {
  const f = fmt(ctx);
  const items = itemList(d.items, f);
  const refunds: DetailRow[] = d.refunds.map((r) => [`${r.label} · ${r.method}`, f.money(r.amount)]);
  return build(ctx, {
    subject: `Booking ${d.bookingNumber} is cancelled`,
    preheader: d.refunds.length ? 'Your refund is on its way.' : 'Your booking has been cancelled.',
    heading: 'Your booking is cancelled',
    body: [
      P(`Dear ${firstName(d.customerName)}, booking ${d.bookingNumber} is cancelled and these pieces are no longer held for you.`),
      Items(items),
      ...(refunds.length ? [Details(refunds, 'Refunded'), Small('Refunds to a card or bank account can take a few working days to arrive.')] : [P('No refund was due on this booking.')]),
      P('We’d be glad to help you find something else. Reply to this email or call us.'),
    ],
    text: [`Dear ${firstName(d.customerName)}, booking ${d.bookingNumber} is cancelled.`, '', textItems(items), '', refunds.length ? `Refunded:\n${textRows(refunds)}` : 'No refund was due.'],
    footnote: CUSTOMER_FOOTNOTE,
  });
};

const staffInvite: Template<'staff-invite'> = (d, ctx) => {
  const f = fmt(ctx);
  const role = d.role === 'admin' ? 'an admin' : 'a member of staff';
  return build(ctx, {
    subject: `${d.invitedBy} invited you to ${ctx.store.storeName}`,
    preheader: `Set your password to start. The link works until ${f.at(d.expiresAt)}.`,
    heading: 'You’re invited',
    body: [
      P(`Hello ${firstName(d.name)}, ${d.invitedBy} has added you to ${ctx.store.storeName} as ${role}. Choose a password to start using the system.`),
      Button('Set my password', d.url),
      Small(`This link works once, until ${f.at(d.expiresAt)}. If it has expired, ask ${d.invitedBy} for a new one.`),
    ],
    text: [`Hello ${firstName(d.name)}, ${d.invitedBy} has added you to ${ctx.store.storeName} as ${role}.`, '', `Set your password: ${d.url}`, '', `The link works once, until ${f.at(d.expiresAt)}.`],
    footnote: 'If you weren’t expecting this, you can ignore it. Nothing happens until the link is used.',
  });
};

const passwordReset: Template<'password-reset'> = (d, ctx) => {
  const f = fmt(ctx);
  const who = d.sentByAdmin ? `${d.sentByAdmin} sent you a link to reset your password.` : 'Someone asked to reset the password for this account.';
  return build(ctx, {
    subject: `Reset your ${ctx.store.storeName} password`,
    preheader: `The link works until ${f.at(d.expiresAt)}.`,
    heading: 'Reset your password',
    body: [P(`Hello ${firstName(d.name)}, ${who}`), Button('Choose a new password', d.url), Small(`This link works once, until ${f.at(d.expiresAt)}.`)],
    text: [`Hello ${firstName(d.name)}, ${who}`, '', `Choose a new password: ${d.url}`, '', `The link works once, until ${f.at(d.expiresAt)}.`],
    footnote: 'If you didn’t ask for this, ignore this email: your password stays as it is.',
  });
};

const passwordChanged: Template<'password-changed'> = (d, ctx) => {
  const f = fmt(ctx);
  const how = d.how === 'reset' ? 'was reset with an emailed link' : 'was changed';
  return build(ctx, {
    subject: `Your ${ctx.store.storeName} password was changed`,
    preheader: `Every device was signed out on ${f.at(d.changedAt)}.`,
    heading: 'Your password was changed',
    body: [
      P(`Hello ${firstName(d.name)}, the password for your account ${how} on ${f.at(d.changedAt)}. For your security, ${d.how === 'reset' ? 'every device' : 'every other device'} was signed out.`),
      P('If this was you, there’s nothing more to do.'),
      Small('If it wasn’t you, ask your store admin to sign you out everywhere and send you a new reset link straight away.'),
      Button('Sign in', d.loginUrl),
    ],
    text: [`Hello ${firstName(d.name)}, the password for your account ${how} on ${f.at(d.changedAt)}.`, '', 'If this was you, there’s nothing more to do. If it wasn’t, ask your store admin to sign you out everywhere and send you a new reset link straight away.', '', `Sign in: ${d.loginUrl}`],
    footnote: 'We send this whenever a password changes. It never contains your password.',
  });
};

const accessRequest: Template<'access-request'> = (d, ctx) => {
  const f = fmt(ctx);
  const rows: DetailRow[] = [['Name', d.name], ['Email', d.email], ['When', f.at(d.requestedAt)]];
  return build(ctx, {
    subject: `${d.name} is asking for access to ${ctx.store.storeName}`,
    preheader: `${d.email} would like an account.`,
    heading: 'Someone is asking for access',
    body: [
      P(`Hello ${firstName(d.adminName)}, ${d.name} asked for an account on the sign-in page.`),
      Details(rows, 'Request'),
      ...(d.message ? [P(`Their note: “${d.message}”`)] : []),
      Button('Review and invite', d.inviteUrl),
      Small('Only invite people you know. Nothing happens unless you send the invite; if you don’t recognise them, ignore this email.'),
    ],
    text: [`Hello ${firstName(d.adminName)}, ${d.name} asked for an account on the sign-in page.`, '', textRows(rows), ...(d.message ? ['', `Their note: ${d.message}`] : []), '', `Review and invite: ${d.inviteUrl}`],
    footnote: 'Sent to every admin of the store. The request didn’t create an account.',
  });
};

const newSignIn: Template<'new-sign-in'> = (d, ctx) => {
  const f = fmt(ctx);
  return build(ctx, {
    subject: `New sign-in to your ${ctx.store.storeName} account`,
    preheader: `${d.device}, ${f.at(d.signedInAt)}.`,
    heading: 'A new device signed in',
    body: [
      P(`Hello ${firstName(d.name)}, your account was just used to sign in from a browser it hasn’t used before.`),
      Details([['Device', d.device], ['When', f.at(d.signedInAt)]], 'Sign-in'),
      P('If this was you, there’s nothing more to do.'),
      Small('If it wasn’t you, sign out that device and change your password now, then tell your store admin.'),
      Button('Review my devices', d.securityUrl),
    ],
    text: [`Hello ${firstName(d.name)}, your account was just used to sign in from a browser it hasn’t used before.`, '', textRows([['Device', d.device], ['When', f.at(d.signedInAt)]]), '', 'If this was you, there’s nothing more to do. If it wasn’t, sign out that device and change your password now, then tell your store admin.', '', `Review your devices: ${d.securityUrl}`],
    footnote: 'We send this when your account signs in from a new browser. It never contains your password or a code.',
  });
};

export const TEMPLATES: { [K in EmailTemplateKey]: Template<K> } = {
  'booking-confirmation': bookingConfirmation,
  'pickup-reminder': pickupReminder,
  'return-reminder': returnReminder,
  'overdue-notice': overdueNotice,
  'thank-you': thankYou,
  invoice,
  'booking-cancellation': cancellation,
  'staff-invite': staffInvite,
  'password-reset': passwordReset,
  'password-changed': passwordChanged,
  'access-request': accessRequest,
  'new-sign-in': newSignIn,
};

export function renderEmail<K extends EmailTemplateKey>(key: K, data: EmailData[K], ctx: EmailContext): RenderedEmail {
  return TEMPLATES[key](data, ctx);
}
