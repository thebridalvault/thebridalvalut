import 'server-only';
import type { ClientSession } from 'mongoose';
import { Category } from '@/models/Category';
import { Product } from '@/models/Product';
import type { CategoryDTO } from '@/services/types';
import type { CategoryInput } from '@/validators/category';
import type { AuditEntry } from './audit';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';

/* Product categories (D-80, api-contract §3 B3). Names are unique ignoring case (collation index). */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

const duplicate = (name: string) => new ApiFailure('DUPLICATE_CATEGORY', `There’s already a category called “${name}”.`);
const isDuplicateKey = (e: unknown) => (e as { code?: number } | null)?.code === 11000;
const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;

/** productCount leaves archived products out. */
async function counts(ids?: unknown[]): Promise<Map<string, number>> {
  const rows = await Product.aggregate<{ _id: unknown; n: number }>([
    { $match: { status: { $ne: 'archived' }, ...(ids ? { category: { $in: ids } } : {}) } },
    { $group: { _id: '$category', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

const toDto = (c: { _id: unknown; name: string }, n: Map<string, number>): CategoryDTO => ({ id: String(c._id), name: c.name, productCount: n.get(String(c._id)) ?? 0 });

export async function listCategories(): Promise<{ items: CategoryDTO[] }> {
  const [rows, n] = await Promise.all([Category.find({}, { name: 1 }).collation(CASE_INSENSITIVE).sort({ name: 1 }).limit(1000).lean(), counts()]);
  return { items: rows.map((c) => toDto(c, n)) };
}

async function assertFree(name: string, exceptId?: string) {
  const clash = await Category.findOne({ name, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, { _id: 1 }).collation(CASE_INSENSITIVE).lean();
  if (clash) throw duplicate(name);
}

export async function createCategory({ name }: CategoryInput, audit: Audit) {
  await assertFree(name);
  return withTransaction(async (session) => {
    let created;
    try {
      [created] = await Category.create([{ name }], { session });
    } catch (e) {
      if (isDuplicateKey(e)) throw duplicate(name);
      throw e;
    }
    await audit({ action: 'category.create', entity: 'category', entityId: String(created!._id), after: { name } }, { session });
    return { category: toDto(created!, new Map()) };
  });
}

export async function updateCategory(id: string, { name }: CategoryInput, audit: Audit) {
  await assertFree(name, id);
  return withTransaction(async (session) => {
    const before = await Category.findById(id, { name: 1 }).session(session).lean();
    if (!before) throw failures.notFound('That category');
    try {
      await Category.updateOne({ _id: id }, { $set: { name } }, { session });
    } catch (e) {
      if (isDuplicateKey(e)) throw duplicate(name);
      throw e;
    }
    await audit({ action: 'category.update', entity: 'category', entityId: id, before: { name: before.name }, after: { name } }, { session });
    return { category: toDto({ _id: before._id, name }, await counts([before._id])) };
  });
}

/** Refused while any product, archived ones too, still points at it. */
export async function deleteCategory(id: string, audit: Audit) {
  await withTransaction(async (session) => {
    const category = await Category.findById(id, { name: 1 }).session(session).lean();
    if (!category) throw failures.notFound('That category');
    const productCount = await Product.countDocuments({ category: id }).session(session);
    if (productCount > 0) {
      throw new ApiFailure('CATEGORY_IN_USE', `${productCount} ${productCount === 1 ? 'product uses' : 'products use'} this category. Move them to another category first.`, { productCount });
    }
    await Category.deleteOne({ _id: id }, { session });
    await audit({ action: 'category.delete', entity: 'category', entityId: id, before: { name: category.name } }, { session });
  });
  return null;
}
