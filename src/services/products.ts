import type { IsoDay } from '@/lib/day';
import type { ProductBulkInput, ProductCreateInput, ProductUpdateInput } from '@/validators/product';
import { API_MODE } from './config';
import { ApiError } from './errors';
import { http } from './http';
import { lazyService } from './lazy';
import type { PageQuery, Paged, ProductAvailability, ProductBulkResult, ProductDTO, ProductFacets, ProductStatus } from './types';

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

export interface UploadOptions {
  /** 0–1 as the bytes go up. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** api-contract.md §3.4. */
export interface ProductsService {
  /** GET /api/products (cost price omitted for Staff) */
  list(query?: ProductListQuery): Promise<Paged<ProductDTO>>;
  /** GET /api/products/[id]. NOT_FOUND */
  get(id: string): Promise<{ product: ProductDTO }>;
  /** POST /api/products. DUPLICATE_SKU, DUPLICATE_BARCODE, VALIDATION_FAILED */
  create(input: ProductCreateInput): Promise<{ product: ProductDTO }>;
  /** PATCH /api/products/[id]. STALE_VERSION, DUPLICATE_SKU, DUPLICATE_BARCODE, PRODUCTS_HAVE_BOOKINGS (deactivate, E19) */
  update(id: string, input: ProductUpdateInput): Promise<{ product: ProductDTO }>;
  /** POST /api/products/bulk (D-100). PRODUCTS_HAVE_BOOKINGS unless confirmFutureBookings */
  bulk(input: ProductBulkInput): Promise<ProductBulkResult>;
  /** GET /api/products/by-barcode/[code]. UNKNOWN_BARCODE */
  byBarcode(code: string): Promise<{ product: ProductDTO }>;
  /** GET /api/products/facets (D-101) */
  facets(): Promise<ProductFacets>;
  /** GET /api/products/[id]/availability?from&to */
  availability(id: string, range: { from: IsoDay; to: IsoDay }): Promise<ProductAvailability>;
  /** POST /api/uploads/product-images, multipart `file` (D-103). VALIDATION_FAILED */
  uploadImage(file: File, options?: UploadOptions): Promise<{ image: { url: string } }>;
}

/* fetch can't report upload progress, so the live upload uses XMLHttpRequest. */
function uploadWithProgress(file: File, { onProgress, signal }: UploadOptions = {}): Promise<{ image: { url: string } }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    body.append('file', file);
    xhr.open('POST', '/api/uploads/product-images');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const json = xhr.response as { image?: { url: string }; error?: { code: string; message: string; details?: Record<string, unknown> } } | null;
      if (xhr.status >= 200 && xhr.status < 300 && json?.image) resolve({ image: json.image });
      else reject(new ApiError(json?.error?.code ?? 'INTERNAL', json?.error?.message ?? 'The photo didn’t upload. Try again.', xhr.status, json?.error?.details));
    };
    xhr.onerror = () => reject(new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.'));
    xhr.onabort = () => reject(new ApiError('ABORTED', 'Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

const liveProducts: ProductsService = {
  list: (query) => http.get('/api/products', query),
  get: (id) => http.get(`/api/products/${id}`),
  create: (input) => http.post('/api/products', input),
  update: (id, input) => http.patch(`/api/products/${id}`, input),
  bulk: (input) => http.post('/api/products/bulk', input),
  byBarcode: (code) => http.get(`/api/products/by-barcode/${encodeURIComponent(code)}`),
  facets: () => http.get('/api/products/facets'),
  availability: (id, range) => http.get(`/api/products/${id}/availability`, range),
  uploadImage: uploadWithProgress,
};

export const products: ProductsService = API_MODE === 'live' ? liveProducts : lazyService(() => import('./mock/products').then((m) => m.mockProducts));
