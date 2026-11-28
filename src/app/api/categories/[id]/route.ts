import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { deleteCategory, updateCategory } from '@/server/categories';
import { categoryInputSchema } from '@/validators/category';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/* PATCH /api/categories/[id] (B3): rename; audited. */
export const PATCH = apiRoute({ permission: 'categories:write', auth: 'session', params, body: categoryInputSchema }, ({ params, body, audit }) => updateCategory(params.id, body, audit));

/* DELETE /api/categories/[id] (B3): CATEGORY_IN_USE while any product, archived ones too, uses it; audited. */
export const DELETE = apiRoute({ permission: 'categories:write', auth: 'session', params }, ({ params, audit }) => deleteCategory(params.id, audit));
