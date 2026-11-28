import { c, FONT } from './theme';

/*
 * The shared email frame (D-200): plain responsive HTML that Resend and Nodemailer send as is.
 * Table layout, inline styles, one media query for phones (≤ 620 px), a hidden preheader, a
 * 600 px column. No images, no web fonts required, no script. Every value is escaped here.
 */

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (ch) => ENTITIES[ch]!);

/** Trusted HTML from these helpers, so it isn't escaped twice. */
export interface Html {
  __html: string;
}
export const html = (s: string): Html => ({ __html: s });
const out = (v: string | Html) => (typeof v === 'string' ? esc(v) : v.__html);

export const P = (text: string | Html, style = '') =>
  html(`<p style="margin:0 0 16px;font-family:${FONT.sans};font-size:16px;line-height:24px;color:${c.textSecondary};${style}">${out(text)}</p>`);

export const Small = (text: string | Html) => html(`<p style="margin:0 0 12px;font-family:${FONT.sans};font-size:14px;line-height:20px;color:${c.textSubtle};">${out(text)}</p>`);

export const Strong = (text: string) => html(`<strong style="color:${c.text};font-weight:600;">${esc(text)}</strong>`);

/** The one call to action: white on cherry (6.0:1), a real link with the URL also written out below. */
export const Button = (label: string, href: string) =>
  html(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;"><tr><td style="border-radius:6px;background:${c.cherry};">
<a href="${esc(href)}" style="display:inline-block;padding:14px 28px;font-family:${FONT.sans};font-size:16px;line-height:20px;font-weight:600;color:${c.white};text-decoration:none;border-radius:6px;">${esc(label)}</a>
</td></tr></table>
${Small(html(`Or paste this link into your browser: <a href="${esc(href)}" style="color:${c.text};text-decoration:underline;word-break:break-all;">${esc(href)}</a>`)).__html}`);

/** Label / value rows in a bordered box (booking details, money). `strong` rows are bold with a rule above. */
export type DetailRow = [label: string, value: string, em?: 'strong'];

export function Details(rows: DetailRow[], title?: string) {
  const body = rows
    .map(([label, value, em]) => {
      const rule = em ? `border-top:1px solid ${c.borderStrong};` : '';
      const weight = em ? `font-weight:700;color:${c.text};` : `color:${c.textSecondary};`;
      return `<tr><td style="${rule}padding:6px 0;font-family:${FONT.sans};font-size:15px;line-height:22px;${weight}">${esc(label)}</td><td align="right" style="${rule}padding:6px 0 6px 12px;font-family:${FONT.sans};font-size:15px;line-height:22px;${weight}">${esc(value)}</td></tr>`;
    })
    .join('');
  return html(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border:1px solid ${c.border};border-radius:8px;"><tr><td style="padding:14px 18px;">
${title ? `<p style="margin:0 0 6px;font-family:${FONT.sans};font-size:12px;line-height:16px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:${c.textSecondary};">${esc(title)}</p>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${body}</table>
</td></tr></table>`);
}

/** Items with a word for what each is (Rental / Sale), so nothing relies on colour. */
export function Items(items: { name: string; detail?: string; tag?: string }[]) {
  const rows = items
    .map(
      (i) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${c.border};font-family:${FONT.sans};font-size:15px;line-height:22px;color:${c.text};">
${i.tag ? `<span style="display:inline-block;margin-right:6px;padding:0 6px;border:1px solid ${c.borderStrong};border-radius:3px;font-size:11px;line-height:18px;font-weight:600;letter-spacing:0.5px;text-transform:uppercase;color:${c.text};">${esc(i.tag)}</span>` : ''}<strong style="font-weight:600;">${esc(i.name)}</strong>
${i.detail ? `<br><span style="font-size:14px;line-height:20px;color:${c.textSubtle};">${esc(i.detail)}</span>` : ''}
</td></tr>`
    )
    .join('');
  return html(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-top:1px solid ${c.border};">${rows}</table>`);
}

export interface EmailStoreInfo {
  storeName: string;
  address: string;
  phone: string;
  email: string;
}

/** The whole document. `preheader` is the inbox preview line. */
export function layout({ store, subject, preheader, heading, body, footnote }: { store: EmailStoreInfo; subject: string; preheader: string; heading: string; body: Html[]; footnote: string }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(subject)}</title>
<style>
  body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; }
  a { color: ${c.text}; }
  @media (max-width: 620px) {
    .tbv-outer { padding: 0 !important; }
    .tbv-card { width: 100% !important; border-radius: 0 !important; border-left: 0 !important; border-right: 0 !important; }
    .tbv-px { padding-left: 20px !important; padding-right: 20px !important; }
    .tbv-h1 { font-size: 28px !important; line-height: 34px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${c.bg};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.bg};">
<tr><td align="center" class="tbv-outer" style="padding:32px 12px;">
<table role="presentation" class="tbv-card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${c.surface};border:1px solid ${c.border};border-radius:12px;overflow:hidden;">
<tr><td class="tbv-px" style="background:${c.ink};padding:24px 40px;border-bottom:4px solid ${c.cherry};">
<p style="margin:0;font-family:${FONT.display};font-size:26px;line-height:30px;font-weight:500;color:${c.white};">${esc(store.storeName)}</p>
</td></tr>
<tr><td class="tbv-px" style="padding:36px 40px 16px;">
<h1 class="tbv-h1" style="margin:0 0 20px;font-family:${FONT.display};font-size:34px;line-height:40px;font-weight:500;color:${c.text};">${esc(heading)}</h1>
${body.map((b) => b.__html).join('\n')}
</td></tr>
<tr><td class="tbv-px" style="padding:20px 40px 32px;border-top:1px solid ${c.border};">
<p style="margin:0 0 6px;font-family:${FONT.sans};font-size:13px;line-height:20px;color:${c.textSubtle};">${esc(store.storeName)} · ${esc(store.address)}</p>
<p style="margin:0 0 6px;font-family:${FONT.sans};font-size:13px;line-height:20px;color:${c.textSubtle};"><a href="tel:${esc(store.phone.replace(/\s/g, ''))}" style="color:${c.textSubtle};">${esc(store.phone)}</a> · <a href="mailto:${esc(store.email)}" style="color:${c.textSubtle};">${esc(store.email)}</a></p>
<p style="margin:0;font-family:${FONT.sans};font-size:13px;line-height:20px;color:${c.textSubtle};">${esc(footnote)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
