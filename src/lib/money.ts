/*
 * Money is integer minor units (CLAUDE.md). Currency and its minor digits come from
 * StoreSettings (`currency`, `currencyMinorDigits` in GET /api/settings/public), so
 * callers pass them in; nothing here assumes a default currency.
 */
export interface CurrencyFormat {
  currency: string;
  minorDigits: number;
  locale?: string;
}

const cache = new Map<string, Intl.NumberFormat>();

function formatter({ currency, minorDigits, locale }: CurrencyFormat, fractionDigits = minorDigits) {
  const key = `${locale ?? ''}|${currency}|${fractionDigits}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    cache.set(key, f);
  }
  return f;
}

/** `wholeWithoutMinor`: whole amounts drop the zero minor part ("₹28,000" not "₹28,000.00"), for the kiosk (D-178). */
export function formatMoney(minor: number, format: CurrencyFormat, { wholeWithoutMinor = false }: { wholeWithoutMinor?: boolean } = {}): string {
  if (!Number.isInteger(minor)) throw new Error(`Money must be integer minor units, got ${minor}`);
  const unit = 10 ** format.minorDigits;
  return formatter(format, wholeWithoutMinor && minor % unit === 0 ? 0 : format.minorDigits).format(minor / unit);
}
