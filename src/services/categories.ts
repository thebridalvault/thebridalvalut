import type { CategoryInput } from '@/validators/category';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { CategoryDTO } from './types';

/** D-80: /api/categories (list S/A, writes A). */
export interface CategoriesService {
  /** GET /api/categories */
  list(): Promise<{ items: CategoryDTO[] }>;
  /** POST /api/categories. DUPLICATE_CATEGORY */
  create(input: CategoryInput): Promise<{ category: CategoryDTO }>;
  /** PATCH /api/categories/[id]. DUPLICATE_CATEGORY */
  update(id: string, input: CategoryInput): Promise<{ category: CategoryDTO }>;
  /** DELETE /api/categories/[id]. CATEGORY_IN_USE while products use it. */
  remove(id: string): Promise<void>;
}

const liveCategories: CategoriesService = {
  list: () => http.get('/api/categories'),
  create: (input) => http.post('/api/categories', input),
  update: (id, input) => http.patch(`/api/categories/${id}`, input),
  remove: (id) => http.delete(`/api/categories/${id}`),
};

export const categories: CategoriesService = API_MODE === 'live' ? liveCategories : lazyService(() => import('./mock/categories').then((m) => m.mockCategories));
