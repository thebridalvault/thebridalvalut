import type { UploadKind } from '@/validators/upload';
import { ApiError } from './errors';
import { http } from './http';

/*
 * Live uploads (api-contract §1.4, D-238): presign → the file goes straight to object storage
 * as the presigned form (XHR, so progress can be shown) → the server completes it. Files never
 * pass through a route handler (Vercel's 4.5 MB body cap).
 */

export interface UploadOptions {
  /** 0–1 as the bytes go up. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface Presigned {
  uploadId: string;
  url: string;
  fields: Record<string, string>;
  expiresAt: string;
}

const failed = () => new ApiError('UPLOAD_INVALID', 'The photo didn’t upload. Try again.');

/** Sends the file to object storage with a presigned form (also used by ID proofs, which presign per customer). */
export function postForm({ url, fields }: Presigned, file: File, { onProgress, signal }: UploadOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError('ABORTED', 'Upload cancelled.'));
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    // The policy fields first; storage reads the file last.
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    body.append('file', file);
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(failed()));
    xhr.onerror = () => reject(new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.'));
    xhr.onabort = () => reject(new ApiError('ABORTED', 'Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/** Uploads one file of `kind` and returns what the server's complete step answers. */
export async function presignedUpload<T>(kind: Exclude<UploadKind, 'id_proof'>, file: File, options: UploadOptions = {}): Promise<T> {
  const presigned = await http.post<Presigned>('/api/uploads/presign', { kind, contentType: file.type, size: file.size });
  await postForm(presigned, file, options);
  if (options.signal?.aborted) throw new ApiError('ABORTED', 'Upload cancelled.');
  return http.post<T>(`/api/uploads/${presigned.uploadId}/complete`);
}
