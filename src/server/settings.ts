import 'server-only';
import type { ClientSession } from 'mongoose';
import { toStoreDay } from '@/lib/dates';
import { Order } from '@/models/Order';
import { StoreSettingsModel } from '@/models/StoreSettings';
import type { PosSettings, PublicSettings } from '@/services/types';
import { invoiceSettingsSchema, taxCurrencySchema, type StoreSettings, type StoreSettingsUpdateInput } from '@/validators/settings';
import type { AuditEntry } from './audit';
import { counterName, currentSeq } from './counters';
import { hashSecret } from './crypto';
import { withTransaction } from './db';
import { ApiFailure } from './errors';

/*
 * StoreSettings (the single `_id: 'store'` document, docs/backend/security.md §18). Setup stores
 * only the store name (D-261), so every read fills the gaps from SETTINGS_DEFAULTS (D-270) and the
 * first save writes the whole document. Reads go through a per-instance cache (getStoreSettings);
 * a save on this instance clears it, other instances pick it up within SETTINGS_CACHE_MS.
 * Derived values (currencyLocked, invoiceMinNextNumber, kiosk.exitPinSet) are computed per read.
 */

/** What the document holds: the API shape minus derived values, plus the PIN hash. */
export type StoredSettings = Omit<StoreSettings, 'currencyLocked' | 'invoiceMinNextNumber' | 'kiosk' | 'privacy'> & {
  kiosk: { showPrices: boolean; idleSeconds: number; exitPinHash?: string };
  privacy: { financialRetentionYears: number };
};

/** D-270: a fresh store is an Indian boutique (the brief's sample data); every value is editable in Settings. */
export const SETTINGS_DEFAULTS: StoredSettings = {
  version: 1,
  storeName: 'The Bridal Vault',
  address: '',
  phone: '',
  email: '',
  taxId: '',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
  currency: 'INR',
  currencyMinorDigits: 2,
  tax: { mode: 'none', rates: [], defaultRateId: '' },
  paymentMethods: ['Cash', 'UPI', 'Card'],
  rental: {
    defaultBufferDays: 2,
    depositRule: { type: 'per_product', value: 0 },
    lateFee: { type: 'per_day_flat', value: 0, graceDays: 0 },
    requireFullPaymentAtPickup: false,
    minAdvanceBp: 0,
    earlyPickupDays: 0,
  },
  invoice: { prefix: 'TBV', nextNumber: 1, resetsYearly: true, bookingPrefix: 'BK', receiptPrefix: 'RCP' },
  terms: { version: 1, text: '', refundPolicy: '' },
  emailSender: { fromName: 'The Bridal Vault', fromAddress: '' },
  whatsapp: {
    enabled: false,
    defaultCountry: 'IN',
    languages: ['en'],
    defaultLanguage: 'en',
    pickupReminder: { daysBefore: 1, at: '10:00' },
    returnReminder: { daysBefore: 1, at: '10:00' },
    overdue: { dailyFor: 7, thenEvery: 3, max: 10 },
    quietHours: { start: '21:00', end: '09:00' },
    supportPhone: '',
    templateNames: {},
    optOutWords: ['STOP', 'UNSUBSCRIBE', 'STOP ALL'],
    emailFallback: false,
  },
  wishlistTtlHours: 2,
  inviteExpiryHours: 72,
  staffMaxDiscountPercent: 0,
  kiosk: { showPrices: true, idleSeconds: 60 },
  privacy: { financialRetentionYears: 8 },
};

const SECTIONS = Object.keys(SETTINGS_DEFAULTS).filter((k) => k !== 'version') as (keyof StoredSettings)[];

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** Stored values over defaults, section by section (arrays replace). */
function withDefaults(doc: Record<string, unknown> | null): StoredSettings {
  const out: Record<string, unknown> = structuredClone(SETTINGS_DEFAULTS);
  if (!doc) return out as StoredSettings;
  for (const key of ['version', ...SECTIONS] as string[]) {
    const v = doc[key];
    if (v === undefined || v === null) continue;
    // Setup's upsert stores Mongoose's empty-array defaults (paymentMethods: []); empty never replaces a real default.
    if (Array.isArray(v) && v.length === 0 && Array.isArray(out[key]) && (out[key] as unknown[]).length > 0) continue;
    out[key] = isPlain(v) && isPlain(out[key]) ? { ...(out[key] as object), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null)) } : v;
  }
  return out as StoredSettings;
}

/** The stored document as written (null before setup), with defaults filled in. */
async function readStored(session?: ClientSession): Promise<{ settings: StoredSettings; versioned: boolean }> {
  const doc = await StoreSettingsModel.findById('store').session(session ?? null).lean<Record<string, unknown>>();
  return { settings: withDefaults(doc), versioned: typeof doc?.version === 'number' };
}

export const SETTINGS_CACHE_MS = 30_000;
let cache: { at: number; value: StoredSettings } | null = null;
/** A cached read in flight: callers that miss together share it. */
let pending: Promise<StoredSettings> | null = null;
/** Bumped by invalidateStoreSettings(), so a read that started before a save never refills the cache. */
let generation = 0;

/** Cached for SETTINGS_CACHE_MS per instance; `fresh` reads the database (money and version checks). */
export async function getStoreSettings(opts: { fresh?: boolean } = {}): Promise<StoredSettings> {
  if (!opts.fresh && cache && Date.now() - cache.at < SETTINGS_CACHE_MS) return cache.value;
  if (!opts.fresh && pending) return pending;
  const started = generation;
  const read = readStored().then(({ settings }) => {
    if (started === generation) cache = { at: Date.now(), value: settings };
    return settings;
  });
  if (!opts.fresh) {
    pending = read;
    read.then(
      () => (pending === read ? (pending = null) : null),
      () => (pending === read ? (pending = null) : null)
    );
  }
  return read;
}

export function invalidateStoreSettings() {
  cache = null;
  pending = null;
  generation += 1;
}

/** The lowest `invoice.nextNumber` allowed: one past the last sale invoice issued in the current series (this store year, or ever without yearly reset). */
async function invoiceMin(s: StoredSettings): Promise<number> {
  const year = toStoreDay(new Date(), s.timezone).slice(0, 4);
  return (await currentSeq(counterName('invoice', year, s.invoice.resetsYearly))) + 1;
}

/** GET /api/settings (Admin): the document plus derived values; the PIN only as `exitPinSet`. */
export async function settingsDto(s: StoredSettings): Promise<StoreSettings> {
  const { kiosk, ...rest } = s;
  const [locked, min] = await Promise.all([Order.exists({}), invoiceMin(s)]);
  return {
    ...rest,
    kiosk: { showPrices: kiosk.showPrices, idleSeconds: kiosk.idleSeconds, exitPinSet: Boolean(kiosk.exitPinHash) },
    currencyLocked: Boolean(locked),
    invoiceMinNextNumber: min,
  };
}

/** GET /api/settings/public: formatting values every screen needs, nothing private. */
export const publicSettingsDto = (s: StoredSettings): PublicSettings => ({
  storeName: s.storeName,
  currency: s.currency,
  currencyMinorDigits: s.currencyMinorDigits,
  timezone: s.timezone,
  locale: s.locale,
  termsVersion: s.terms.version,
});

/** GET /api/settings/pos (D-127): what the register needs, readable by Staff. */
export const posSettingsDto = (s: StoredSettings): PosSettings => ({
  version: s.version,
  storeName: s.storeName,
  address: s.address,
  phone: s.phone,
  email: s.email,
  taxId: s.taxId || undefined,
  timezone: s.timezone,
  locale: s.locale,
  currency: s.currency,
  currencyMinorDigits: s.currencyMinorDigits,
  tax: s.tax,
  paymentMethods: s.paymentMethods,
  rental: {
    defaultBufferDays: s.rental.defaultBufferDays,
    depositRule: s.rental.depositRule,
    minAdvanceBp: s.rental.minAdvanceBp ?? 0,
    requireFullPaymentAtPickup: s.rental.requireFullPaymentAtPickup,
    lateFee: s.rental.lateFee,
    earlyPickupDays: s.rental.earlyPickupDays ?? 0,
  },
  staffMaxDiscountPercent: s.staffMaxDiscountPercent,
  invoicePrefix: s.invoice.prefix,
  terms: s.terms,
  whatsapp: { enabled: s.whatsapp.enabled, emailFallback: s.whatsapp.emailFallback, defaultCountry: s.whatsapp.defaultCountry },
});

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * PATCH /api/settings. Checks the version, re-validates the sections that only make sense
 * together (tax with currency, invoice prefixes with each other) on the merged result, applies
 * the business rules (currency locked after the first order, invoice numbers only move forward),
 * bumps the terms version when the wording changes, hashes a new exit PIN, then writes the whole
 * document and one audit row (changed sections, before and after) in one transaction.
 */
export async function updateStoreSettings(input: StoreSettingsUpdateInput, actorId: string, audit: Audit): Promise<StoreSettings> {
  const { settings: current, versioned } = await readStored();
  const { version, kiosk, ...patch } = input;
  if (version !== current.version) throw new ApiFailure('STALE_VERSION', 'Someone else saved settings while you were editing.', { current: current.version });

  const next = structuredClone(current) as StoredSettings & Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) next[k] = structuredClone(v);

  if (patch.currency !== undefined || patch.currencyMinorDigits !== undefined || patch.tax || patch.paymentMethods) {
    taxCurrencySchema.parse({ currency: next.currency, currencyMinorDigits: next.currencyMinorDigits, tax: next.tax, paymentMethods: next.paymentMethods });
  }
  if (patch.invoice || patch.terms) invoiceSettingsSchema.parse({ invoice: next.invoice, terms: next.terms });

  if (next.currency !== current.currency && (await Order.exists({}))) {
    throw new ApiFailure('CURRENCY_LOCKED', 'The currency can’t change after the first sale, so past amounts keep their meaning.');
  }
  if (patch.invoice && patch.invoice.nextNumber !== current.invoice.nextNumber) {
    const min = await invoiceMin(current);
    if (patch.invoice.nextNumber < min) {
      throw new ApiFailure('INVOICE_NUMBER_TOO_LOW', `Invoice ${min - 1} has already been issued. The next number must be ${min} or higher.`, { min });
    }
  }
  // Terms are versioned by the server: a wording change makes a new version (orders keep theirs).
  if (patch.terms) next.terms = { ...patch.terms, version: patch.terms.text !== current.terms.text ? current.terms.version + 1 : current.terms.version };
  // D-170: the exit PIN is write-only; an empty one keeps the current PIN.
  if (kiosk) next.kiosk = { showPrices: kiosk.showPrices, idleSeconds: kiosk.idleSeconds, exitPinHash: kiosk.exitPin ? await hashSecret(kiosk.exitPin) : current.kiosk.exitPinHash };

  const changed = SECTIONS.filter((k) => !same(next[k], current[k]));
  if (changed.length === 0) return settingsDto(current);

  const { version: _v, ...fields } = next;
  const filter = versioned ? { _id: 'store', version: current.version } : { _id: 'store', version: { $exists: false } };
  // The answer is the document as it will read back, so it isn't read again after the write; its
  // derived values (currencyLocked, invoiceMinNextNumber) are looked up while the transaction runs.
  const saved = withDefaults({ ...next, version: current.version + 1 });
  const [, dto] = await Promise.all([
    withTransaction(async (session) => {
      const update = versioned ? { $set: { ...fields, updatedBy: actorId }, $inc: { version: 1 } } : { $set: { ...fields, updatedBy: actorId, version: current.version + 1 } };
      const updated = await StoreSettingsModel.findOneAndUpdate(filter, update, { session, upsert: !versioned, projection: { _id: 1 } }).lean();
      if (!updated && versioned) throw new ApiFailure('STALE_VERSION', 'Someone else saved settings while you were editing.', { current: current.version + 1 });
      const pick = (s: Record<string, unknown>) => Object.fromEntries(changed.map((k) => [k, s[k]]));
      await audit(
        {
          action: 'settings.update',
          entity: 'settings',
          entityId: 'store',
          before: pick(current),
          after: pick(next),
          meta: { sections: changed, ...(kiosk?.exitPin ? { exitLockChanged: true } : {}) },
        },
        { session, critical: true }
      );
    }),
    settingsDto(saved),
  ]);
  invalidateStoreSettings();
  return dto;
}
