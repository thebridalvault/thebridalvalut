import { readFile } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { localPath, objectStore, usingLocalStore, verifyLocal, type LocalPolicy } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Development stand-in for Cloudinary (D-284, D-378), so uploads work end to end offline.
 * Answers 404 in production and whenever Cloudinary is configured. It accepts only
 * what the signed policy allows: that key, that Content-Type, 1 byte up to the size limit,
 * before the policy expires. Deleted with the other dev routes at go-live.
 *   POST /api/dev/storage/upload          the presigned form (fields + file)
 *   GET  /api/dev/storage/public/<key>    a public object (the CDN)
 *   GET  /api/dev/storage/private/<key>?exp&sig   a presigned private read
 */

const notFound = () => NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 });
const refuse = (message: string, status = 403) => NextResponse.json({ error: { code: 'UPLOAD_INVALID', message } }, { status });

type Ctx = { params: Promise<{ path: string[] }> };

export async function POST(req: Request, { params }: Ctx) {
  if (!usingLocalStore()) return notFound();
  const { path } = await params;
  if (path.join('/') !== 'upload') return notFound();
  const form = await req.formData().catch(() => null);
  if (!form) return refuse('Send the upload form.', 400);
  const policyRaw = String(form.get('policy') ?? '');
  if (!verifyLocal(policyRaw, String(form.get('signature') ?? ''))) return refuse('The upload signature is invalid.');
  const policy = JSON.parse(Buffer.from(policyRaw, 'base64url').toString('utf8')) as LocalPolicy;
  if (Date.now() > policy.expires) return refuse('The upload link has expired.');
  if (form.get('key') !== policy.key || form.get('Content-Type') !== policy.contentType) return refuse('The upload doesn’t match its policy.');
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size < 1 || file.size > policy.maxBytes) return refuse('The file is empty or too large.', 400);
  const store = await objectStore();
  await store.put(policy.bucket, policy.key, Buffer.from(await file.arrayBuffer()), policy.contentType);
  return new Response(null, { status: 204 });
}

export async function GET(req: Request, { params }: Ctx) {
  if (!usingLocalStore()) return notFound();
  const [bucket, ...rest] = (await params).path;
  const key = rest.join('/');
  if (bucket === 'private') {
    const url = new URL(req.url);
    const exp = url.searchParams.get('exp') ?? '';
    if (!verifyLocal(`private/${key}:${exp}`, url.searchParams.get('sig') ?? '') || Date.now() > Number(exp)) return refuse('This link has expired.');
  } else if (bucket !== 'public' || key.startsWith('tmp/')) return notFound();
  try {
    const file = localPath(bucket, key);
    const [body, type] = await Promise.all([readFile(file), readFile(`${file}.type`, 'utf8').catch(() => 'application/octet-stream')]);
    return new Response(new Uint8Array(body), {
      headers: { 'content-type': type, 'cache-control': bucket === 'public' ? 'public, max-age=3600' : 'no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch {
    return notFound();
  }
}
