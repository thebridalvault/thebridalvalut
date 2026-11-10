import { storeSettingsUpdateSchema } from '@/validators/settings';
import { ApiError } from '../errors';
import type { SettingsService } from '../settings';
import { currentActor, mockDb, requireAdmin } from './db';
import { clone, isScenario, simulate } from './scenario';

export const mockSettings: SettingsService = {
  async get() {
    await simulate();
    await requireAdmin();
    const db = mockDb();
    return clone({ ...db.settings, currencyLocked: db.orders.length > 0 });
  },

  async update(input) {
    await simulate();
    await requireAdmin();
    const parsed = storeSettingsUpdateSchema.safeParse(input);
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED', parsed.error.issues[0]!.message, 400, { issues: parsed.error.issues });
    const db = mockDb();
    const current = db.settings;
    const { version, kiosk, ...patch } = parsed.data;
    if (version !== current.version || isScenario('conflict')) {
      throw new ApiError('STALE_VERSION', 'Someone else saved settings while you were editing.', 409, { current: current.version + (isScenario('conflict') ? 1 : 0) });
    }
    if (patch.currency && patch.currency !== current.currency && db.orders.length > 0) {
      throw new ApiError('CURRENCY_LOCKED', 'The currency can’t change after the first sale, so past amounts keep their meaning.', 409);
    }
    if (patch.invoice && patch.invoice.nextNumber < current.invoiceMinNextNumber) {
      throw new ApiError('INVOICE_NUMBER_TOO_LOW', `Invoice ${current.invoiceMinNextNumber - 1} has already been issued. The next number must be ${current.invoiceMinNextNumber} or higher.`, 409, {
        min: current.invoiceMinNextNumber,
      });
    }
    const next = { ...current, ...clone(patch) };
    // Terms are versioned: a text change creates a new version (orders keep the one they accepted).
    if (patch.terms && patch.terms.text !== current.terms.text) next.terms = { text: patch.terms.text, version: current.terms.version + 1 };
    else next.terms = current.terms;
    // D-170: the PIN is write-only; an empty one keeps the current PIN.
    if (kiosk) {
      const { exitPin, ...rest } = kiosk;
      if (exitPin) db.kioskExitPin = exitPin;
      next.kiosk = { ...rest, exitPinSet: current.kiosk.exitPinSet || Boolean(exitPin) };
    }
    next.version = current.version + 1;
    db.settings = next;
    return clone({ ...next, currencyLocked: db.orders.length > 0 });
  },

  async getPublic() {
    await simulate();
    const s = mockDb().settings;
    return { storeName: s.storeName, currency: s.currency, currencyMinorDigits: s.currencyMinorDigits, timezone: s.timezone, locale: s.locale, termsVersion: s.terms.version };
  },

  async getPos() {
    await simulate();
    await currentActor();
    const s = mockDb().settings;
    return clone({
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
      rental: { defaultBufferDays: s.rental.defaultBufferDays, depositRule: s.rental.depositRule, minAdvanceBp: s.rental.minAdvanceBp ?? 0, requireFullPaymentAtPickup: s.rental.requireFullPaymentAtPickup, lateFee: s.rental.lateFee, earlyPickupDays: s.rental.earlyPickupDays ?? 0 },
      staffMaxDiscountPercent: s.staffMaxDiscountPercent,
      invoicePrefix: s.invoice.prefix,
      terms: s.terms,
    });
  },
};
