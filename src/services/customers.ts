import { isContactQuery } from '@/lib/customer-constants';
import type { CustomerCreateInput, CustomerUpdateInput, WhatsAppConsentInput } from '@/validators/customer';
import type { IdProofKind } from '@/lib/customer-constants';
import { http } from './http';
import type { BookingSummary, CustomerContact, CustomerDTO, CustomerListFilter, CustomerListItem, CustomerProfile, DuplicateSuggestion, IdProofDTO, PageQuery, Paged } from './types';
import { postForm, type Presigned } from './uploads';

/** api-contract.md §3 B4. Live responses mask phone and email (`contactMasked`, D-293). */
export interface CustomersService {
  /** GET /api/customers: q matches part of a name, or a whole phone number or email (D-291; those go by POST /api/customers/search, D-359); `filter` narrows (D-155). */
  list(query?: { q?: string; filter?: CustomerListFilter } & PageQuery): Promise<Paged<CustomerListItem>>;
  /** POST /api/customers. VALIDATION_FAILED, DUPLICATE_PHONE { customerId, name } (D-125) */
  create(input: CustomerCreateInput): Promise<{ customer: CustomerDTO }>;
  /** GET /api/customers/[id]. NOT_FOUND */
  get(id: string): Promise<CustomerProfile>;
  /** PATCH /api/customers/[id]. DUPLICATE_PHONE, VALIDATION_FAILED, NOT_FOUND, INVALID_TRANSITION (deleted) */
  update(id: string, input: CustomerUpdateInput): Promise<CustomerProfile>;
  /** GET /api/customers/[id]/contact (B4): full phone, email and address. customers:read_pii; every call is audited. */
  contact(id: string): Promise<CustomerContact>;
  /** POST /api/customers/[id]/whatsapp: WhatsApp consent with the number to use, or opt out. Audited. VALIDATION_FAILED (number), INVALID_TRANSITION (deleted) */
  setWhatsApp(id: string, input: WhatsAppConsentInput): Promise<CustomerProfile>;
  /** GET /api/customers/[id]/bookings (B4): newest start first. */
  bookings(id: string, query?: PageQuery): Promise<Paged<BookingSummary>>;
  /** GET /api/customers/[id]/duplicates (D-156): same phone (last 10 digits) or email. */
  duplicates(id: string): Promise<{ items: DuplicateSuggestion[] }>;
  /** Presign → private storage → POST /api/customers/[id]/id-proofs (D-153, D-238). UPLOAD_INVALID, VALIDATION_FAILED */
  uploadIdProof(id: string, file: File, kind: IdProofKind): Promise<{ idProof: IdProofDTO }>;
  /** GET /api/customers/[id]/id-proofs/[proofId]: a link that works for 5 minutes. Audited. */
  idProofUrl(id: string, proofId: string): Promise<{ url: string; expiresAt: string }>;
  /** DELETE /api/customers/[id]/id-proofs/[proofId]. Admin, step-up. Audited. */
  removeIdProof(id: string, proofId: string): Promise<void>;
  /** POST /api/customers/[id]/merge (B4, no screen yet): `id` folds into `intoId`, which is returned. Admin, step-up. */
  merge(id: string, intoId: string): Promise<CustomerProfile>;
  /** DELETE /api/customers/[id] (B4 erasure, no screen yet): anonymises; orders and payments stay. Admin, step-up. INVALID_TRANSITION */
  remove(id: string): Promise<void>;
}

const liveCustomers: CustomersService = {
  list: (query) => (query?.q && isContactQuery(query.q) ? http.post('/api/customers/search', query) : http.get('/api/customers', query)),
  create: (input) => http.post('/api/customers', input),
  get: (id) => http.get(`/api/customers/${id}`),
  update: (id, input) => http.patch(`/api/customers/${id}`, input),
  contact: (id) => http.get(`/api/customers/${id}/contact`),
  setWhatsApp: (id, input) => http.post(`/api/customers/${id}/whatsapp`, input),
  bookings: (id, query) => http.get(`/api/customers/${id}/bookings`, query),
  duplicates: (id) => http.get(`/api/customers/${id}/duplicates`),
  async uploadIdProof(id, file, kind) {
    const presigned = await http.post<Presigned>(`/api/customers/${id}/id-proofs/presign`, { contentType: file.type, size: file.size });
    await postForm(presigned, file);
    return http.post(`/api/customers/${id}/id-proofs`, { uploadId: presigned.uploadId, kind, fileName: file.name });
  },
  idProofUrl: (id, proofId) => http.get(`/api/customers/${id}/id-proofs/${proofId}`),
  removeIdProof: (id, proofId) => http.delete(`/api/customers/${id}/id-proofs/${proofId}`),
  merge: (id, intoId) => http.post(`/api/customers/${id}/merge`, { intoId }),
  remove: (id) => http.delete(`/api/customers/${id}`),
};

export const customers: CustomersService = liveCustomers;
