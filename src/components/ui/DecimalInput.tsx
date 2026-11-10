'use client';

import { forwardRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { Input, type InputProps } from './Input';

/*
 * Inputs that edit integers stored at a fixed scale: money in minor units (CLAUDE.md) and
 * percentages in basis points. The person types a decimal ("1,250.50", "18"); the value
 * reported is always an integer, or null while the field is empty or unreadable.
 */

interface DecimalInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type' | 'inputMode'> {
  value: number | null | undefined;
  onValueChange: (value: number | null) => void;
  /** Digits after the decimal point: 2 → 125050 shows as 1250.50. */
  scale: number;
  locale?: string;
  prefix?: string;
  suffix?: string;
}

function toText(value: number | null | undefined, scale: number, locale?: string) {
  if (value === null || value === undefined) return '';
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: scale, useGrouping: true }).format(value / 10 ** scale);
}

/** "1,25,000.5" → 12500050 at scale 2. Integer maths on the digit string, so no float drift. */
export function parseScaled(text: string, scale: number): number | null {
  const clean = text.replace(/[^\d.]/g, '');
  if (!clean || (clean.match(/\./g)?.length ?? 0) > 1) return null;
  const [whole = '', frac = ''] = clean.split('.');
  if (frac.length > scale) return null;
  return Number(whole || '0') * 10 ** scale + Number(frac.padEnd(scale, '0') || '0');
}

const DecimalInput = forwardRef<HTMLInputElement, DecimalInputProps>(function DecimalInput(
  { value, onValueChange, scale, locale, prefix, suffix, onFocus, onBlur, className, ...rest },
  ref
) {
  // While focused the raw text is kept, so typing "12." isn't reformatted under the caret.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      ref={ref}
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      className={cn('tabular', className)}
      leftIcon={prefix ? <span className="text-sm font-medium text-fg-secondary">{prefix}</span> : undefined}
      rightSlot={suffix ? <span className="pr-1 text-sm font-medium text-fg-secondary">{suffix}</span> : undefined}
      value={draft ?? toText(value, scale, locale)}
      onFocus={(e) => {
        setDraft(value === null || value === undefined ? '' : String(value / 10 ** scale));
        onFocus?.(e);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onValueChange(parseScaled(e.target.value, scale));
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
});

function currencySymbol(currency: string, locale?: string) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

export interface MoneyInputProps extends Omit<DecimalInputProps, 'scale' | 'prefix' | 'suffix'> {
  /** ISO 4217 from StoreSettings. */
  currency: string;
  /** StoreSettings.currencyMinorDigits */
  minorDigits: number;
}

/** Edits integer minor units in the store currency. */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput({ currency, minorDigits, locale, ...rest }, ref) {
  return <DecimalInput ref={ref} {...rest} scale={minorDigits} locale={locale} prefix={currencySymbol(currency, locale)} />;
});

/** Edits basis points (1800 = 18%) as a percentage with up to two decimals. */
export const PercentInput = forwardRef<HTMLInputElement, Omit<DecimalInputProps, 'scale' | 'prefix' | 'suffix'>>(function PercentInput(props, ref) {
  return <DecimalInput ref={ref} {...props} scale={2} suffix="%" />;
});
