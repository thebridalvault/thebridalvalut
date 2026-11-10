import { cn } from '@/lib/cn';
import { formatMoney } from '@/lib/money';

export interface MoneyProps {
  /** Integer minor units (e.g. 125000 = 1,250.00 when minorDigits is 2). */
  amount: number;
  /** ISO 4217 code from StoreSettings. Never hard-code it. */
  currency: string;
  /** From StoreSettings.currencyMinorDigits. */
  minorDigits: number;
  locale?: string;
  className?: string;
}

/** Formats integer minor units with the store currency. Always tabular so columns align. */
export function Money({ amount, currency, minorDigits, locale, className }: MoneyProps) {
  return <span className={cn('tabular whitespace-nowrap', className)}>{formatMoney(amount, { currency, minorDigits, locale })}</span>;
}
