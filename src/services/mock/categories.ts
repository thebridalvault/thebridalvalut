import { categoryInputSchema } from '@/validators/category';
import type { CategoriesService } from '../categories';
import { ApiError } from '../errors';
import type { CategoryDTO } from '../types';
import { mockDb, nextId, notFound, requireAdmin } from './db';
import type { MockCategory } from './fixtures';
import { isScenario, simulate } from './scenario';

function toDTO(c: MockCategory): CategoryDTO {
  return { id: c.id, name: c.name, productCount: mockDb().products.filter((p) => p.category === c.id && p.status !== 'archived').length };
}

function parse(input: unknown) {
  const parsed = categoryInputSchema.safeParse(input);
  if (!parsed.success) throw new ApiError('VALIDATION_FAILED', parsed.error.issues[0]!.message, 400, { issues: parsed.error.issues });
  return parsed.data;
}

function assertUnique(name: string, exceptId?: string) {
  if (mockDb().categories.some((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase())) {
    throw new ApiError('DUPLICATE_CATEGORY', `There’s already a category called “${name}”.`, 409);
  }
}

export const mockCategories: CategoriesService = {
  async list() {
    await simulate();
    return { items: isScenario('empty') ? [] : mockDb().categories.map(toDTO) };
  },

  async create(input) {
    await simulate();
    await requireAdmin();
    const { name } = parse(input);
    assertUnique(name);
    const category = { id: nextId(2), name };
    mockDb().categories.push(category);
    return { category: toDTO(category) };
  },

  async update(id, input) {
    await simulate();
    await requireAdmin();
    const { name } = parse(input);
    const category = mockDb().categories.find((c) => c.id === id);
    if (!category) throw notFound('category');
    assertUnique(name, id);
    category.name = name;
    return { category: toDTO(category) };
  },

  async remove(id) {
    await simulate();
    await requireAdmin();
    const db = mockDb();
    const category = db.categories.find((c) => c.id === id);
    if (!category) throw notFound('category');
    const productCount = db.products.filter((p) => p.category === id).length;
    if (productCount > 0) {
      throw new ApiError('CATEGORY_IN_USE', `${productCount} ${productCount === 1 ? 'product uses' : 'products use'} this category. Move them to another category first.`, 409, { productCount });
    }
    db.categories = db.categories.filter((c) => c.id !== id);
  },
};
