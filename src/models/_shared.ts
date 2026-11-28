import 'server-only';
import mongoose, { type Model, type Schema } from 'mongoose';

/*
 * Model conventions (docs/backend/data-model.md): money is an integer in minor units, days are
 * UTC-midnight Dates, enums come from the shared constants in src/lib and src/validators.
 */

/** Integer minor units, ≥ 0 (use `allowNegative` nowhere today). */
export const money = { type: Number, validate: { validator: Number.isInteger, message: 'Money must be whole minor units.' }, min: 0 } as const;
export const moneyRequired = { ...money, required: true } as const;

/** A whole day stored as UTC midnight. */
export const day = {
  type: Date,
  validate: { validator: (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, message: 'Days are stored as UTC midnight.' },
} as const;
export const dayRequired = { ...day, required: true } as const;

export const ref = (model: string) => ({ type: mongoose.Schema.Types.ObjectId, ref: model }) as const;

/** Reuse the compiled model across hot reloads and warm functions. */
export function defineModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

const QUERY_WRITE_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const;

/**
 * Payments, receipts, return records and the audit log are append-only (D-19): corrections are
 * new rows. Every Mongoose path that changes or removes a stored row throws: query updates and
 * deletes (including findById* forms), document save/updateOne/deleteOne, and bulkWrite. Raw driver
 * access (`Model.collection`) bypasses Mongoose; the production database user (bv_app) has no update
 * or delete grant on these collections (docs/backend/database-hardening.md §3).
 */
/** Model names made append-only; src/server/db-roles.ts gives bv_app only find and insert on them (B8). */
export const APPEND_ONLY_MODELS = new Set<string>();

/** `label` is the model's name. */
export function appendOnly(schema: Schema, label: string) {
  APPEND_ONLY_MODELS.add(label);
  const refuse = () => {
    throw new Error(`${label} is append-only.`);
  };
  for (const op of QUERY_WRITE_OPS) schema.pre(op, { query: true, document: false }, refuse);
  schema.pre(['updateOne', 'deleteOne'], { document: true, query: false }, refuse);
  schema.pre('save', function () {
    if (!this.isNew) refuse();
  });
  schema.pre('bulkWrite', function (ops) {
    if (ops.some((op) => !('insertOne' in op))) refuse();
  });
}
