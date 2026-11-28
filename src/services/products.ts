import type { IsoDay } from '@/lib/day';
import type { ProductBulkInput, ProductCreateInput, ProductUpdateInput } from '@/validators/product';
import { http } from './http';
import type { PageQuery, Paged, ProductAvailability, ProductBulkResult, ProductDTO, ProductFacets, ProductLabel, ProductStatus } from './types';
import { presignedUpload, type UploadOptions } from './uploads';

export type { UploadOptions };

export interface ProductListQuery extends PageQuery {
  /** Name, SKU or barcode (D-99). */
  q?: string;
  category?: string;
  mode?: 'rent' | 'sale';
  status?: ProductStatus;
  size?: string;
  colour?: string;
  /**
   * D-101: only rentable products free on every day of [availableFrom, availableTo + the
   * product's buffer], the window a booking for those dates would block.
   */
  availableFrom?: IsoDay;
  availableTo?: IsoDay;
  /** D-104: comma-separated ids, for the labels page. */
  ids?: string;
}

/** api-contract.md §3.4. */
export interface ProductsService {
  /** GET /api/products (cost price omitted for Staff) */
  list(query?: ProductListQuery): Promise<Paged<ProductDTO>>;
  /** GET /api/products/[id]. NOT_FOUND */
  get(id: string): Promise<{ product: ProductDTO }>;
  /** POST /api/products. DUPLICATE_SKU, DUPLICATE_BARCODE, VALIDATION_FAILED */
  create(input: ProductCreateInput): Promise<{ product: ProductDTO }>;
  /** PATCH /api/products/[id] (+ If-Match: the version edited). STALE_VERSION, DUPLICATE_SKU, DUPLICATE_BARCODE, PRODUCTS_HAVE_BOOKINGS (deactivate, E19) */
  update(id: string, input: ProductUpdateInput): Promise<{ product: ProductDTO }>;
  /** POST /api/products/bulk (D-100). PRODUCTS_HAVE_BOOKINGS unless confirmFutureBookings */
  bulk(input: ProductBulkInput): Promise<ProductBulkResult>;
  /** GET /api/products/by-barcode/[code]. UNKNOWN_BARCODE */
  byBarcode(code: string): Promise<{ product: ProductDTO }>;
  /** GET /api/products/facets (D-101) */
  facets(): Promise<ProductFacets>;
  /** GET /api/products/[id]/availability?from&to */
  availability(id: string, range: { from: IsoDay; to: IsoDay }): Promise<ProductAvailability>;
  /** GET /api/products/labels?ids= (≤ 100): what a label prints, in the order asked. */
  labels(ids: string[]): Promise<{ items: ProductLabel[] }>;
  /** POST /api/uploads/presign → the bucket → POST /api/uploads/[uploadId]/complete (D-238). UPLOAD_INVALID */
  uploadImage(file: File, options?: UploadOptions): Promise<{ image: { url: string; placeholder?: string } }>;
}

const liveProducts: ProductsService = {
  list: (query) => http.get('/api/products', query),
  get: (id) => http.get(`/api/products/${id}`),
  create: (input) => http.post('/api/products', input),
  update: (id, input) => http.patch(`/api/products/${id}`, input, { ifMatch: input.version }),
  bulk: (input) => http.post('/api/products/bulk', input),
  byBarcode: (code) => http.get(`/api/products/by-barcode/${encodeURIComponent(code)}`),
  facets: () => http.get('/api/products/facets'),
  availability: (id, range) => http.get(`/api/products/${id}/availability`, range),
  labels: (ids) => http.get('/api/products/labels', { ids: ids.join(',') }),
  uploadImage: (file, options) => presignedUpload('product_image', file, options),
};

export const products: ProductsService = liveProducts;
