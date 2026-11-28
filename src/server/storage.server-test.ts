import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { v2 as cloudinary } from 'cloudinary';
import { cloudinaryAsset, cloudinaryStore, localStore } from './storage';

/* D-378: the Cloudinary store's mapping and signing (no network), and the local store's sweep. */

const creds = { cloudName: 'tbv-test', apiKey: '123456789012345', apiSecret: 'test-secret-not-real' };

describe('Cloudinary store', () => {
  test('re-encoded images are image resources without the extension; everything else is raw, byte for byte', () => {
    assert.deepEqual(cloudinaryAsset('public', 'products/ab12.webp'), { resourceType: 'image', publicId: 'products/ab12', format: 'webp', type: 'upload' });
    assert.deepEqual(cloudinaryAsset('private', 'booking-photos/ab12.webp'), { resourceType: 'image', publicId: 'booking-photos/ab12', format: 'webp', type: 'authenticated' });
    assert.deepEqual(cloudinaryAsset('private', 'tmp/ab12'), { resourceType: 'raw', publicId: 'tmp/ab12', format: '', type: 'authenticated' });
    assert.deepEqual(cloudinaryAsset('private', 'id-proofs/ab12.pdf'), { resourceType: 'raw', publicId: 'id-proofs/ab12.pdf', format: '', type: 'authenticated' });
  });

  test('the upload form is signed for exactly that public ID, as authenticated, never overwriting', async () => {
    const store = cloudinaryStore(cloudinary, creds);
    const { url, fields } = await store.presignPost({ bucket: 'private', key: 'tmp/ab12', contentType: 'image/jpeg', maxBytes: 5 * 1024 * 1024, expiresSec: 300 });
    assert.equal(url, 'https://api.cloudinary.com/v1_1/tbv-test/raw/upload');
    assert.equal(fields.public_id, 'tmp/ab12');
    assert.equal(fields.type, 'authenticated');
    assert.equal(fields.overwrite, 'false');
    assert.equal(fields.api_key, creds.apiKey);
    assert.ok(!('api_secret' in fields), 'the secret never leaves the server');
    const { signature, api_key: _, ...signed } = fields;
    assert.equal(signature, cloudinary.utils.api_sign_request(signed, creds.apiSecret));
    assert.notEqual(signature, cloudinary.utils.api_sign_request({ ...signed, public_id: 'products/other' }, creds.apiSecret));
  });

  test('public URLs are this cloud’s CDN; private links are signed and expire', async () => {
    const store = cloudinaryStore(cloudinary, creds);
    assert.equal(store.publicUrl('products/ab12.webp'), 'https://res.cloudinary.com/tbv-test/image/upload/products/ab12.webp');
    const before = Math.floor(Date.now() / 1000);
    const link = new URL(await store.presignGet('id-proofs/ab12.pdf', 300));
    assert.equal(link.origin + link.pathname, 'https://api.cloudinary.com/v1_1/tbv-test/raw/download');
    assert.equal(link.searchParams.get('public_id'), 'id-proofs/ab12.pdf');
    assert.equal(link.searchParams.get('type'), 'authenticated');
    assert.ok(link.searchParams.get('signature'));
    const expires = Number(link.searchParams.get('expires_at'));
    assert.ok(expires >= before + 300 && expires <= before + 302);
  });
});

describe('local store sweep', () => {
  test('deleteOlderThan removes only old files under the prefix, with their type files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tbv-storage-'));
    try {
      const store = localStore(root);
      for (const key of ['tmp/old', 'tmp/new', 'id-proofs/old.pdf']) await store.put('private', key, Buffer.from('x'), 'application/octet-stream');
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      for (const key of ['tmp/old', 'id-proofs/old.pdf']) await utimes(join(root, 'private', key), twoDaysAgo, twoDaysAgo);

      assert.equal(await store.deleteOlderThan('private', 'tmp/', 24 * 60 * 60 * 1000), 1);
      assert.equal(await store.head('private', 'tmp/old'), null);
      assert.ok(await store.head('private', 'tmp/new'));
      assert.ok(await store.head('private', 'id-proofs/old.pdf'), 'other prefixes are untouched');
      // A prefix that was never written is simply empty.
      assert.equal(await store.deleteOlderThan('private', 'documents/sent/', 1), 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
