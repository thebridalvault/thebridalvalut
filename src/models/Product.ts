import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { BUFFER_DAYS_MAX, PRODUCT_STATUSES, RENTAL_PRICE_UNITS, TRACKING_MODES } from '@/validators/product';
import { defineModel, money, ref } from './_shared';

/*
 * data-model.md §1 products. `version` guards admin edits (STALE_VERSION); `availabilityRev` is
 * the checkout lock counter bumped inside the booking transaction (handoff §5), never `version`.
 */
const imageSchema = new Schema(
  {
    /** Public storage key, `products/<random>.webp` on Cloudinary (D-237, D-378). */
    key: String,
    url: { type: String, required: true },
    alt: { type: String, required: true, maxlength: 200 },
    placeholder: { type: String, maxlength: 1500 },
    /** Exactly one image is primary; the first one unless another is marked (D-102). */
    isPrimary: { type: Boolean, default: false },
  },
  { _id: false }
);

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sku: { type: String, required: true, uppercase: true, trim: true },
    /** Defaults to the SKU when none is given (B0). */
    barcode: { type: String, required: true, uppercase: true, trim: true },
    category: { ...ref('Category'), required: true },
    description: { type: String, maxlength: 2000 },
    tracking: { type: String, enum: TRACKING_MODES, required: true },
    /** 0 once a sale takes the last unit (sold out, D-305); edits still need 1 or more. */
    stockQty: { type: Number, required: true, min: 0, max: 9999 },
    usableQty: { type: Number, required: true, min: 0 },
    sellable: { type: Boolean, required: true },
    rentable: { type: Boolean, required: true },
    salePrice: money,
    rentalPrice: money,
    rentalPriceUnit: { type: String, enum: RENTAL_PRICE_UNITS, required: true },
    depositAmount: money,
    costPrice: money,
    bufferDays: { type: Number, min: 0, max: BUFFER_DAYS_MAX },
    size: String,
    colour: String,
    tags: { type: [String], default: [] },
    images: { type: [imageSchema], default: [] },
    showOnKiosk: { type: Boolean, default: false },
    featured: { type: Boolean, default: false },
    status: { type: String, enum: PRODUCT_STATUSES, required: true, default: 'active' },
    version: { type: Number, default: 1 },
    availabilityRev: { type: Number, default: 0 },
  },
  { timestamps: true }
);
/*
 * Keeps a product consistent with itself (B0): barcode falls back to the SKU, one primary image,
 * rent and/or sale with a price above zero for each mode offered, usable units within stock.
 */
productSchema.pre('validate', function () {
  if (!this.barcode && this.sku) this.barcode = this.sku;
  if (this.images.length) {
    const primary = Math.max(0, this.images.findIndex((img) => img.isPrimary));
    this.images.forEach((img, i) => (img.isPrimary = i === primary));
  }
  if (!this.rentable && !this.sellable) this.invalidate('rentable', 'A product must be for rent, for sale, or both.');
  if (this.rentable && !(this.rentalPrice! > 0)) this.invalidate('rentalPrice', 'A rentable product needs a rental price above zero.');
  if (this.sellable && !(this.salePrice! > 0)) this.invalidate('salePrice', 'A product for sale needs a sale price above zero.');
  if (this.usableQty > this.stockQty) this.invalidate('usableQty', 'Usable units can’t exceed stock.');
});

productSchema.index({ sku: 1 }, { unique: true });
productSchema.index({ barcode: 1 }, { unique: true });
productSchema.index({ category: 1, status: 1 });
productSchema.index({ status: 1, showOnKiosk: 1, featured: 1 });
// The inventory list's sort, with the collation every name sort uses (src/server/products.ts BY_NAME).
productSchema.index({ name: 1, _id: 1 }, { collation: { locale: 'en', strength: 2 } });
productSchema.index({ name: 'text', sku: 'text', barcode: 'text', tags: 'text' });

export type ProductDoc = InferSchemaType<typeof productSchema>;
export const Product = defineModel('Product', productSchema);
