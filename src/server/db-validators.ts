import 'server-only';
import mongoose from 'mongoose';
import { RETURN_CONDITIONS } from '@/lib/booking-constants';
import { ALL_PAYMENT_KINDS, PAYMENT_DIRECTIONS, STORED_BOOKING_STATUSES } from '@/lib/constants';

/*
 * Database-side rules for the two collections money and availability rest on (B5 prompt): even a
 * write that skips Mongoose (a script, the shell, a future bug) can't store a fractional amount, an
 * unknown status or a window that ends before it starts. Mongoose stays the first line; these are
 * the floor. Applied by `npm run db:indexes` and by the server tests (validationAction: error).
 *
 * Integers: the driver stores whole numbers as int32 (or double past 2^31), so money is
 * `multipleOf: 1` over all three numeric types rather than a bsonType check.
 */

const whole = (min: number) => ({ bsonType: ['int', 'long', 'double'], multipleOf: 1, minimum: min });
const day = { bsonType: 'date' };

export const BOOKING_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['bookingNumber', 'orderId', 'customerId', 'status', 'lines', 'createdBy'],
    properties: {
      bookingNumber: { bsonType: 'string', minLength: 1 },
      orderId: { bsonType: 'objectId' },
      customerId: { bsonType: 'objectId' },
      status: { enum: [...STORED_BOOKING_STATUSES] },
      createdBy: { bsonType: 'objectId' },
      rentalTotal: whole(0),
      depositTotal: whole(0),
      lines: {
        bsonType: 'array',
        minItems: 1,
        items: {
          bsonType: 'object',
          required: ['productId', 'nameSnapshot', 'qty', 'unitPrice', 'depositAmount', 'bufferDays', 'priceUnit', 'rentalDays', 'lineTotal', 'startDate', 'endDate', 'blockedFrom', 'blockedUntil'],
          properties: {
            productId: { bsonType: 'objectId' },
            nameSnapshot: { bsonType: 'string' },
            qty: whole(1),
            unitPrice: whole(0),
            depositAmount: whole(0),
            bufferDays: whole(0),
            priceUnit: { enum: ['per_rental', 'per_day'] },
            rentalDays: whole(1),
            lineTotal: whole(0),
            startDate: day,
            endDate: day,
            blockedFrom: day,
            blockedUntil: day,
            condition: { enum: [...RETURN_CONDITIONS] },
          },
        },
      },
    },
  },
  // Every line: end ≥ start and blockedUntil ≥ blockedFrom (booking-state-machine §5 invariant 4).
  $expr: {
    $allElementsTrue: [
      {
        $map: {
          input: '$lines',
          as: 'l',
          in: { $and: [{ $gte: ['$$l.endDate', '$$l.startDate'] }, { $gte: ['$$l.blockedUntil', '$$l.blockedFrom'] }] },
        },
      },
    ],
  },
};

export const PAYMENT_VALIDATOR = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['orderId', 'kind', 'direction', 'amount', 'method', 'takenBy', 'at'],
    properties: {
      orderId: { bsonType: 'objectId' },
      bookingId: { bsonType: 'objectId' },
      kind: { enum: [...ALL_PAYMENT_KINDS] },
      direction: { enum: [...PAYMENT_DIRECTIONS] },
      amount: whole(1),
      method: { bsonType: 'string', minLength: 1, maxLength: 80 },
      reference: { bsonType: 'string', maxLength: 80 },
      takenBy: { bsonType: 'objectId' },
      at: { bsonType: 'date' },
      receiptId: { bsonType: 'objectId' },
    },
  },
};

const VALIDATORS: Record<string, object> = { bookings: BOOKING_VALIDATOR, payments: PAYMENT_VALIDATOR };

/** Creates the collections if needed and sets their validators (idempotent). */
export async function applyCollectionValidators(): Promise<string[]> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Connect to the database first.');
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  const done: string[] = [];
  for (const [name, validator] of Object.entries(VALIDATORS)) {
    if (existing.has(name)) await db.command({ collMod: name, validator, validationLevel: 'strict', validationAction: 'error' });
    else await db.createCollection(name, { validator, validationLevel: 'strict', validationAction: 'error' });
    done.push(name);
  }
  return done;
}
