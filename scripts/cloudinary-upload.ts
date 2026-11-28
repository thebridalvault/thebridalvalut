/*
 * npm run cloudinary:upload -- <photo…> [--sku <SKU>]
 *
 * D-378: bulk-adds product photos (JPG, PNG or WebP, ≤ 5 MB each) to Cloudinary through the same
 * checks as the app's uploads (D-285): the bytes decide the type, then each photo is re-encoded to
 * WebP without metadata and stored as `products/<random>.webp` in the public area. Prints one line
 * per photo with its URL. With --sku, the photos are also added to that product (after its current
 * ones, up to the 12-photo limit), audited as `product.update`. Without Cloudinary credentials it
 * writes to the local dev store, and says so.
 */
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import '@/models';
import { Product } from '@/models/Product';
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_MAX_COUNT } from '@/validators/product';
import { writeAudit } from '@/server/audit';
import { connectDb, disconnectDb } from '@/server/db';
import { reencodeImage, sniffImageType } from '@/server/images';
import { objectStore } from '@/server/storage';
import { newKey } from '@/server/uploads';

interface Stored {
  key: string;
  url: string;
  alt: string;
  placeholder: string;
}

function parseArgs(argv: string[]) {
  const files: string[] = [];
  let sku: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--sku') sku = argv[++i]?.trim().toUpperCase();
    else files.push(argv[i]!);
  }
  if (!files.length) throw new Error('Usage: npm run cloudinary:upload -- <photo…> [--sku <SKU>]');
  if (sku === '') throw new Error('--sku takes a product SKU.');
  return { files, sku };
}

/** "red-lehenga_front.jpg" → "red lehenga front". */
const altOf = (file: string) => basename(file, extname(file)).replace(/[-_]+/g, ' ').trim().slice(0, 200) || 'Product photo';

async function main() {
  const { files, sku } = parseArgs(process.argv.slice(2));
  if (sku) await connectDb();
  const product = sku ? await Product.findOne({ sku }, { images: 1, version: 1, name: 1 }).lean<{ _id: unknown; name: string; version: number; images: { url: string }[] }>() : null;
  if (sku && !product) throw new Error(`No product with SKU ${sku}.`);
  if (product && product.images.length + files.length > PRODUCT_IMAGE_MAX_COUNT) {
    throw new Error(`${sku} has ${product.images.length} photos; a product takes at most ${PRODUCT_IMAGE_MAX_COUNT}.`);
  }

  const store = await objectStore();
  console.log(`Storing in ${store.kind === 'cloudinary' ? 'Cloudinary' : `the ${store.kind} store (no Cloudinary credentials)`}.`);
  const stored: Stored[] = [];
  let failed = 0;
  for (const file of files) {
    try {
      const raw = await readFile(file);
      if (raw.length > PRODUCT_IMAGE_MAX_BYTES) throw new Error(`over ${PRODUCT_IMAGE_MAX_BYTES / (1024 * 1024)} MB`);
      const type = sniffImageType(raw);
      if (!type) throw new Error('not a JPG, PNG or WebP photo');
      const image = await reencodeImage(raw, type);
      const key = newKey('products');
      await store.put('public', key, image.data, 'image/webp');
      stored.push({ key, url: store.publicUrl(key), alt: altOf(file), placeholder: image.placeholder });
      console.log(`${file} → ${store.publicUrl(key)}`);
    } catch (e) {
      failed++;
      console.error(`${file}: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  if (product && stored.length) {
    const added = stored.map((s, i) => ({ ...s, isPrimary: product.images.length === 0 && i === 0 }));
    // `version` guards against an admin editing the product at the same time (STALE_VERSION).
    const r = await Product.updateOne({ _id: product._id, version: product.version }, { $push: { images: { $each: added } }, $inc: { version: 1 } });
    if (r.modifiedCount !== 1) {
      await Promise.all(stored.map((s) => store.delete('public', s.key).catch(() => undefined)));
      throw new Error(`${sku} changed while uploading; run it again.`);
    }
    await writeAudit({ type: 'cron' }, { action: 'product.update', entity: 'product', entityId: String(product._id), meta: { source: 'cloudinary-upload', imagesAdded: added.length } }, { critical: true });
    console.log(`Added ${added.length} photo${added.length === 1 ? '' : 's'} to ${product.name} (${sku}).`);
  }
  if (failed) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
