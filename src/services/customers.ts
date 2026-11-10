import type { CustomerCreateInput, CustomerUpdateInput } from '@/validators/customer';
import type { IdProofKind } from '@/lib/customer-constants';
import { API_MODE } from './config';
import { ApiError } from './errors';
import { http } from './http';
import { lazyService } from './lazy';
import type { CustomerDTO, CustomerListFilter, CustomerListItem, CustomerProfile, DuplicateSuggestion, IdProofDTO, PageQuery, Paged } from './types';

/** api-contract.md §3.5. */
export interface CustomersService {
  /** GET /api/customers: q matches name, phone or email; `filter` narrows (D-155). */
  list(query?: { q?: string; filter?: CustomerListFilter } & PageQuery): Promise<Paged<CustomerListItem>>;
  /** POST /api/customers. VALIDATION_FAILED, DUPLICATE_PHONE { customerId, name } (D-125) */
  create(input: CustomerCreateInput): Promise<{ customer: CustomerDTO }>;
  /** GET /api/customers/[id]. NOT_FOUND */
  get(id: string): Promise<CustomerProfile>;
  /** PATCH /api/customers/[id]. DUPLICATE_PHONE, VALIDATION_FAILED, NOT_FOUND */
  update(id: string, input: CustomerUpdateInput): Promise<CustomerProfile>;
  /** GET /api/customers/[id]/duplicates (D-156): same phone (last 10 digits) or email. */
  duplicates(id: string): Promise<{ items: DuplicateSuggestion[] }>;
  /** POST /api/customers/[id]/id-proofs (D-153): multipart, private storage. VALIDATION_FAILED */
  uploadIdProof(id: string, file: File, kind: IdProofKind): Promise<{ idProof: IdProofDTO }>;
  /** GET /api/customers/[id]/id-proofs/[proofId]: a link that works for 5 minutes. */
  idProofUrl(id: string, proofId: string): Promise<{ url: string; expiresAt: string }>;
  /** DELETE /api/customers/[id]/id-proofs/[proofId]. Audited. */
  removeIdProof(id: string, proofId: string): Promise<void>;
}

const liveCustomers: CustomersService = {
  list: (query) => http.get('/api/customers', query),
  create: (input) => http.post('/api/customers', input),
  get: (id) => http.get(`/api/customers/${id}`),
  update: (id, input) => http.patch(`/api/customers/${id}`, input),
  duplicates: (id) => http.get(`/api/customers/${id}/duplicates`),
  async uploadIdProof(id, file, kind) {
    const body = new FormData();
    body.set('file', file);
    body.set('kind', kind);
    let res: Response;
    try {
      res = await fetch(`/api/customers/${id}/id-proofs`, { method: 'POST', body, credentials: 'same-origin' });
    } catch {
      throw new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.');
    }
    const json = (await res.json().catch(() => null)) as { idProof?: IdProofDTO; error?: { code: string; message: string } } | null;
    if (!res.ok || !json?.idProof) throw new ApiError(json?.error?.code ?? 'INTERNAL', json?.error?.message ?? 'The file didn’t upload. Try again.', res.status);
    return { idProof: json.idProof };
  },
  idProofUrl: (id, proofId) => http.get(`/api/customers/${id}/id-proofs/${proofId}`),
  removeIdProof: (id, proofId) => http.delete(`/api/customers/${id}/id-proofs/${proofId}`),
};

export const customers: CustomersService = API_MODE === 'live' ? liveCustomers : lazyService(() => import('./mock/customers').then((m) => m.mockCustomers));
