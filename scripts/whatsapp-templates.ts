/*
 * npm run whatsapp:templates -- [--dry-run | --submit | --status] [--store "The Bridal Vault"] [--languages en,hi]
 *
 * The customer message templates (docs/whatsapp/templates.md), from src/lib/notifications/templates.ts.
 *   --dry-run (default)  prints the exact request bodies; sends nothing.
 *   --submit             creates each template in the WhatsApp Business Account, category UTILITY.
 *                        A DOCUMENT header needs a sample file: a small sample bill is uploaded once
 *                        with Meta's Resumable Upload API (POST /{app-id}/uploads, then
 *                        POST /upload:{id}) for its `header_handle`. A template that already exists
 *                        is reported and skipped.
 *   --status             lists each template's status and category as Meta has it.
 * Needs WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID (+ WHATSAPP_APP_ID for --submit);
 * WHATSAPP_GRAPH_API_VERSION pins the Graph API version (default v27.0). The token is never printed.
 * Meta reviews each template (usually minutes, up to 24 hours); the webhook then reports the result.
 */
import { NOTIFICATION_TYPES, WHATSAPP_LANGUAGES, type WhatsAppLanguage } from '@/lib/notifications/constants';
import { NOTIFICATION_TEMPLATES, SAMPLE_VALUES, STORE, TEMPLATE_CATEGORY, TEMPLATE_FOOTER, templateParams } from '@/lib/notifications/templates';

const GRAPH = 'https://graph.facebook.com';

function parseArgs(argv: string[]) {
  let mode: 'dry-run' | 'submit' | 'status' = 'dry-run';
  let store = 'The Bridal Vault';
  let languages: WhatsAppLanguage[] = ['en'];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--submit') mode = 'submit';
    else if (a === '--status') mode = 'status';
    else if (a === '--dry-run') mode = 'dry-run';
    else if (a === '--store') store = (argv[++i] ?? '').trim();
    else if (a === '--languages') languages = (argv[++i] ?? '').split(',').map((l) => l.trim()) as WhatsAppLanguage[];
    else throw new Error(`Unknown option ${a}. Usage: npm run whatsapp:templates -- [--dry-run | --submit | --status] [--store "Name"] [--languages en,hi]`);
  }
  if (!store) throw new Error('--store takes the business name customers know.');
  for (const l of languages) if (!(WHATSAPP_LANGUAGES as readonly string[]).includes(l)) throw new Error(`Unknown language ${l}. Use one of ${WHATSAPP_LANGUAGES.join(', ')}.`);
  return { mode, store, languages };
}

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example and docs/whatsapp/setup-guide.md).`);
  return v;
}
const version = () => process.env.WHATSAPP_GRAPH_API_VERSION || 'v27.0';

/** The create-template request body for one type and language. */
export function templateRequest(type: (typeof NOTIFICATION_TYPES)[number], language: WhatsAppLanguage, store: string, headerHandle?: string) {
  const def = NOTIFICATION_TEMPLATES[type];
  const text = def.body[language];
  if (!text) return null;
  const components: unknown[] = [];
  if (def.header === 'DOCUMENT') components.push({ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [headerHandle ?? '<header_handle from the resumable upload>'] } });
  components.push({ type: 'BODY', text: text.replaceAll(STORE, store), example: { body_text: [templateParams(def, SAMPLE_VALUES).map((p) => p.value)] } });
  components.push({ type: 'FOOTER', text: TEMPLATE_FOOTER });
  return { name: def.name, language, category: TEMPLATE_CATEGORY, parameter_format: 'POSITIONAL', components };
}

/** A one-page sample bill for Meta's reviewers (no real customer data): a minimal PDF with a valid xref table. */
export function samplePdf(store: string): Buffer {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '');
  const lines = [store, 'Sample bill BK-2026-000142', 'Ivory lace gown, Pearl tiara and 2 more', 'Total: INR 25,000.00   Paid: INR 10,000.00   Balance due: INR 15,000.00'];
  const stream = `BT /F1 14 Tf 56 780 Td 20 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

async function graph(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await fetch(`${GRAPH}/${version()}/${path}`, { ...init, headers: { authorization: `Bearer ${need('WHATSAPP_ACCESS_TOKEN')}`, ...(init.headers ?? {}) } });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = body.error as { message?: string; code?: number; error_user_msg?: string } | undefined;
    throw new Error(`Meta said ${res.status}${err?.code ? ` (#${err.code})` : ''}: ${err?.error_user_msg ?? err?.message ?? 'no message'}`);
  }
  return body;
}

/** Resumable Upload API: a session on the app, then the bytes; answers the `h` handle a template header uses. */
async function headerHandle(pdf: Buffer): Promise<string> {
  const appId = need('WHATSAPP_APP_ID');
  const session = await graph(`${appId}/uploads?file_name=sample-bill.pdf&file_length=${pdf.length}&file_type=application/pdf`, { method: 'POST' });
  const id = String(session.id ?? '');
  if (!id.startsWith('upload:')) throw new Error('The upload session had no id.');
  const res = await fetch(`${GRAPH}/${version()}/${id}`, { method: 'POST', headers: { authorization: `OAuth ${need('WHATSAPP_ACCESS_TOKEN')}`, file_offset: '0' }, body: new Uint8Array(pdf) });
  const body = (await res.json().catch(() => ({}))) as { h?: string; error?: { message?: string } };
  if (!res.ok || !body.h) throw new Error(`The sample upload failed: ${body.error?.message ?? res.status}`);
  return body.h;
}

async function main() {
  const { mode, store, languages } = parseArgs(process.argv.slice(2));

  if (mode === 'status') {
    const waba = need('WHATSAPP_BUSINESS_ACCOUNT_ID');
    const r = await graph(`${waba}/message_templates?fields=name,language,status,category&limit=200`);
    const ours = new Set(Object.values(NOTIFICATION_TEMPLATES).map((t) => t.name));
    for (const t of (r.data as { name: string; language: string; status: string; category: string }[]) ?? []) {
      if (ours.has(t.name)) console.log(`${t.name.padEnd(24)} ${t.language.padEnd(6)} ${t.status.padEnd(10)} ${t.category}`);
    }
    return;
  }

  const handle = mode === 'submit' && Object.values(NOTIFICATION_TEMPLATES).some((t) => t.header === 'DOCUMENT') ? await headerHandle(samplePdf(store)) : undefined;
  for (const type of NOTIFICATION_TYPES) {
    for (const language of languages) {
      const body = templateRequest(type, language, store, handle);
      if (!body) {
        console.log(`- ${NOTIFICATION_TEMPLATES[type].name} (${language}): no text for this language yet; add it to src/lib/notifications/templates.ts.`);
        continue;
      }
      if (mode === 'dry-run') {
        console.log(JSON.stringify(body, null, 2));
        continue;
      }
      try {
        const r = await graph(`${need('WHATSAPP_BUSINESS_ACCOUNT_ID')}/message_templates`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        console.log(`✓ ${body.name} (${language}): ${String(r.status ?? 'submitted')}, category ${String(r.category ?? TEMPLATE_CATEGORY)}`);
      } catch (e) {
        console.log(`✗ ${body.name} (${language}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  if (mode === 'submit') console.log('Meta reviews each template; run with --status to follow, or watch Settings › WhatsApp.');
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
