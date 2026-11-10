'use client';

import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert } from '@/components/ui/Alert';
import { MoneyInput, PercentInput } from '@/components/ui/DecimalInput';
import { FormField } from '@/components/ui/FormField';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Stepper } from '@/components/ui/Stepper';
import { Switch } from '@/components/ui/Switch';
import { formatMoney } from '@/lib/money';
import { rentalRulesSchema, type RentalRulesInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

const EXAMPLE_DAYS = 5;
const EXAMPLE_LATE_DAYS = 2;
/** Rent used in the minimum-advance example: 30,000 in the store currency. */
const EXAMPLE_RENT_MAJOR = 30_000;

export function RentalRulesTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { control, handleSubmit, reset, setValue, formState } = useForm<RentalRulesInput>({ resolver: zodResolver(rentalRulesSchema), defaultValues: settings.rental });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);
  const [buffer, deposit, late, minAdvance] = useWatch({ control, name: ['defaultBufferDays', 'depositRule', 'lateFee', 'minAdvanceBp'] });
  const fmt = { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale };
  const money = (minor: number) => formatMoney(minor, fmt);
  const pct = (bp: number) => `${bp / 100}%`;
  const billableLate = Math.max(0, EXAMPLE_LATE_DAYS - late.graceDays);
  const exampleRent = EXAMPLE_RENT_MAJOR * 10 ** settings.currencyMinorDigits;

  const onSubmit = handleSubmit(async (values) => {
    if (await save({ rental: values }, 'Rental rules')) reset(values);
  });

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <Alert tone="info">Changes apply to new bookings. Existing bookings keep the buffer, price and deposit they were booked with.</Alert>

      <FieldGroup title="Cleaning buffer" description="Days an item stays blocked after its return date, for cleaning and checks. A product can set its own.">
        <Controller
          control={control}
          name="defaultBufferDays"
          render={({ field }) => <Stepper label="Default buffer (days)" value={field.value} onValueChange={field.onChange} min={0} max={30} className="max-w-xs" />}
        />
        <p className="text-sm text-fg-secondary">
          A {EXAMPLE_DAYS}-day rental blocks the item for <span className="font-medium text-fg">{EXAMPLE_DAYS + buffer} days</span> ({EXAMPLE_DAYS} rented + {buffer} cleaning).
        </p>
      </FieldGroup>

      <FieldGroup title="Security deposit" description="Taken at pickup and refunded after the return check.">
        <Controller
          control={control}
          name="depositRule.type"
          render={({ field }) => (
            <RadioGroup
              legend="How deposits are set"
              hideLegend
              name="deposit-type"
              value={field.value}
              onValueChange={(type) => {
                field.onChange(type);
                setValue('depositRule.value', type === settings.rental.depositRule.type ? settings.rental.depositRule.value : 0, { shouldDirty: true });
              }}
              options={[
                { value: 'per_product', label: 'Each product’s own deposit', description: 'Set on each product. Products without one take no deposit.' },
                { value: 'percent', label: 'A percentage of the rental price', description: 'Products with their own deposit keep it.' },
                { value: 'flat', label: 'The same amount for every rental item', description: 'Products with their own deposit keep it.' },
              ]}
            />
          )}
        />
        {deposit.type !== 'per_product' && (
          <Controller
            control={control}
            name="depositRule.value"
            render={({ field }) => (
              <FormField label={deposit.type === 'percent' ? 'Deposit (% of rental price)' : 'Deposit per item'} error={errors.depositRule?.value?.message} className="max-w-xs" required>
                {deposit.type === 'percent' ? (
                  <PercentInput value={field.value} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} locale={settings.locale} />
                ) : (
                  <MoneyInput value={field.value} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} />
                )}
              </FormField>
            )}
          />
        )}
      </FieldGroup>

      <FieldGroup title="Late returns" description="Charged per day after the return date. Staff see the amount at return; admins can waive it.">
        <Controller
          control={control}
          name="lateFee.type"
          render={({ field }) => (
            <RadioGroup
              legend="How late fees are worked out"
              hideLegend
              name="late-type"
              value={field.value}
              onValueChange={(type) => {
                field.onChange(type);
                setValue('lateFee.value', type === settings.rental.lateFee.type ? settings.rental.lateFee.value : 0, { shouldDirty: true });
              }}
              options={[
                { value: 'per_day_flat', label: 'A fixed amount per late day' },
                { value: 'per_day_percent', label: 'A percentage of the rental price per late day' },
              ]}
            />
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Controller
            control={control}
            name="lateFee.value"
            render={({ field }) => (
              <FormField label={late.type === 'per_day_flat' ? 'Fee per late day' : 'Fee per late day (% of rental price)'} error={errors.lateFee?.value?.message} required>
                {late.type === 'per_day_flat' ? (
                  <MoneyInput value={field.value} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} />
                ) : (
                  <PercentInput value={field.value} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} locale={settings.locale} />
                )}
              </FormField>
            )}
          />
          <Controller
            control={control}
            name="lateFee.graceDays"
            render={({ field }) => <Stepper label="Grace days (no fee)" value={field.value} onValueChange={field.onChange} min={0} max={14} />}
          />
        </div>
        <p className="text-sm text-fg-secondary">
          Returned {EXAMPLE_LATE_DAYS} days late:{' '}
          <span className="font-medium text-fg">
            {billableLate === 0
              ? 'no fee (within the grace days)'
              : late.type === 'per_day_flat'
                ? `${money(late.value * billableLate)} (${billableLate} × ${money(late.value)})`
                : `${pct(late.value * billableLate)} of the rental price (${billableLate} × ${pct(late.value)})`}
          </span>
          .
        </p>
      </FieldGroup>

      <FieldGroup title="Rent payments" description="Sales are always paid in full. Rent can be paid in full at booking, as an advance, or later; each payment gets its own receipt.">
        <Controller
          control={control}
          name="minAdvanceBp"
          render={({ field }) => (
            <FormField label="Minimum advance at booking (% of the rent)" hint="0% lets staff reserve without payment." error={errors.minAdvanceBp?.message} className="max-w-xs">
              <PercentInput value={field.value ?? 0} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} locale={settings.locale} />
            </FormField>
          )}
        />
        <p className="text-sm text-fg-secondary">
          A {money(exampleRent)} rental:{' '}
          <span className="font-medium text-fg">{minAdvance ? `at least ${money(Math.ceil((exampleRent * minAdvance) / 10_000))} at booking` : 'nothing required at booking'}</span>.
        </p>
        <Controller
          control={control}
          name="requireFullPaymentAtPickup"
          render={({ field }) => (
            <Switch
              label="Balance must be paid before pickup"
              description="Off: the balance can also be paid at return. Admins can still let an item go with a balance due."
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />
      </FieldGroup>

      <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save rental rules" onDiscard={() => reset(settings.rental)} />
    </form>
  );
}
