import 'server-only';
import sharp, { type Metadata } from 'sharp';
import { PRODUCT_IMAGE_TYPES } from '@/validators/product';

/*
 * Image checks for completed uploads (api-contract §1.4, D-285). The bytes decide what a file
 * is, never its name or the type the browser claimed: the magic number must match the type the
 * upload was presigned for, and sharp must decode it as that format. Every image is then
 * re-encoded, which drops EXIF (GPS included), XMP, ICC and anything appended to the file.
 */

export type ImageType = (typeof PRODUCT_IMAGE_TYPES)[number];

/** Longest side after re-encoding (the prompt's 2400 px). */
export const IMAGE_MAX_DIMENSION = 2400;
/** Decompression-bomb guard: refuse images over 40 megapixels before decoding them. */
const MAX_INPUT_PIXELS = 40_000_000;
const SHARP_FORMAT: Record<ImageType, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

/** The image type the first bytes announce, or null. */
export function sniffImageType(buf: Buffer): ImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export class InvalidImage extends Error {
  constructor(readonly reason: 'type' | 'decode' | 'size') {
    super(`Invalid image: ${reason}`);
    this.name = 'InvalidImage';
  }
}

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
  /** A ~16 px WebP data URI for a blurred placeholder while the photo loads. */
  placeholder: string;
}

/**
 * Checks `buf` is a real image of `declared` type, then re-encodes it to WebP: turned upright
 * (EXIF orientation applied before the metadata is dropped), at most IMAGE_MAX_DIMENSION on its
 * longer side, first frame only, no metadata.
 */
export async function reencodeImage(buf: Buffer, declared: ImageType): Promise<ProcessedImage> {
  if (sniffImageType(buf) !== declared) throw new InvalidImage('type');
  const opts = { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' as const, animated: false };
  let meta: Metadata;
  try {
    meta = await sharp(buf, opts).metadata();
  } catch {
    throw new InvalidImage('decode');
  }
  if (meta.format !== SHARP_FORMAT[declared] || !meta.width || !meta.height) throw new InvalidImage('decode');
  if (meta.width * meta.height > MAX_INPUT_PIXELS) throw new InvalidImage('size');
  try {
    const { data, info } = await sharp(buf, opts)
      .rotate()
      .resize({ width: IMAGE_MAX_DIMENSION, height: IMAGE_MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const tiny = await sharp(data).resize({ width: 16, height: 16, fit: 'inside' }).webp({ quality: 40 }).toBuffer();
    return { data, width: info.width, height: info.height, placeholder: `data:image/webp;base64,${tiny.toString('base64')}` };
  } catch {
    throw new InvalidImage('decode');
  }
}
