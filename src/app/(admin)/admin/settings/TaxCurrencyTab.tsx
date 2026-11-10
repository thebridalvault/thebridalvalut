'use client';

import { useMemo } from 'react';
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Lock, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { PercentInput } from '@/components/ui/DecimalInput';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Select } from '@/components/ui/Select';
import { taxCurrencySchema, type TaxCurrencyInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

const CURRENCIES = ['INR', 'AED', 'AUD', 'CAD', 'EUR', 'GBP', 'SGD', 'USD'];

/* RHF field arrays need objects, so payment methods are edited as { name } and saved as strings. */
type FormValues = Omit<TaxCurrencyInput, 'paymentMethods'> & { paymentMethods: { name: string }[] };

const minorDigitsOf = (currency: string) => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

function valuesOf(s: SectionProps['settings']): FormValues {
  return { currency: s.currency, currencyMinorDigits: s.currencyMinorDigits, tax: structuredClone(s.tax), paymentMethods: s.paymentMethods.map((name) => ({ name })) };
}

const schemaResolver = zodResolver(taxCurrencySchema);

/** Validates with the shared schema (methods as strings), keeping the form's own shape on success. */
const resolver: Resolver<FormValues> = async (values, ctx, opts) => {
  const result = await schemaResolver({ ...values, paymentMethods: values.paymentMethods.map((m) => m.name) }, ctx, opts as never);
  return Object.keys(result.errors).length ? { values: {}, errors: result.errors as FieldErrors<FormValues> } : { values, errors: {} };
};

export function TaxCurrencyTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { control, register, handleSubmit, reset, setValue, formState } = useForm<FormValues>({ resolver, defaultValues: valuesOf(settings) });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);
  // keyName keeps each rate's own `id` intact (RHF would otherwise overwrite it).
  const rates = useFieldArray({ control, name: 'tax.rates', keyName: 'key' });
  const methods = useFieldArray({ control, name: 'paymentMethods' });
  const [mode, defaultRateId, currency] = useWatch({ control, name: ['tax.mode', 'tax.defaultRateId', 'currency'] });
  const names = useMemo(() => new Intl.DisplayNames([settings.locale], { type: 'currency' }), [settings.locale]);

  const onSubmit = handleSubmit(async (values) => {
    const patch = { ...values, paymentMethods: values.paymentMethods.map((m) => m.name.trim()) };
    if (await save(patch, 'Tax and currency')) reset(values);
  });

  const rateErrors = errors.tax?.rates;
  const methodsError = (errors.paymentMethods as { message?: string; root?: { message?: string } } | undefined);

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <FieldGroup title="Currency" description="All prices and payments are in one currency.">
        <FormField
          label="Currency"
          hint={settings.currencyLocked ? 'Locked after the first sale, so past amounts keep their meaning.' : `Amounts use ${minorDigitsOf(currency)} decimal places.`}
          className="max-w-sm"
        >
          <Select
            options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${names.of(c) ?? c}` }))}
            disabled={settings.currencyLocked}
            title={settings.currencyLocked ? 'Locked after the first sale.' : undefined}
            {...register('currency', { onChange: (e) => setValue('currencyMinorDigits', minorDigitsOf(e.target.value), { shouldDirty: true }) })}
          />
        </FormField>
        {settings.currencyLocked && (
          <p className="flex items-center gap-2 text-sm text-fg-subtle">
            <Lock className="size-4" aria-hidden="true" />
            Currency is locked.
          </p>
        )}
      </FieldGroup>

      <FieldGroup title="Tax" description="Each product uses the default rate unless it picks another.">
        <Controller
          control={control}
          name="tax.mode"
          render={({ field }) => (
            <RadioGroup
              legend="How prices are shown"
              name="tax-mode"
              value={field.value}
              onValueChange={field.onChange}
              options={[
                { value: 'inclusive', label: 'Prices include tax', description: 'The tag price is what the customer pays. Invoices show the tax inside it.' },
                { value: 'exclusive', label: 'Tax is added at checkout', description: 'Invoices add tax on top of the tag price.' },
                { value: 'none', label: 'No tax', description: 'Invoices show no tax lines.' },
              ]}
            />
          )}
        />

        {mode !== 'none' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">Rates</legend>
            <div className="hidden grid-cols-[1fr_9rem_6rem_2.75rem] gap-3 px-1 text-xs font-semibold uppercase tracking-wide text-fg-secondary sm:grid">
              <span>Name</span>
              <span>Rate</span>
              <span>Default</span>
              <span className="sr-only">Remove</span>
            </div>
            {rates.fields.map((f, i) => {
              const isDefault = defaultRateId === f.id;
              return (
                <div key={f.key} className="grid grid-cols-[1fr_9rem] items-start gap-3 sm:grid-cols-[1fr_9rem_6rem_2.75rem]">
                  <FormField label={`Rate ${i + 1} name`} hideLabel error={rateErrors?.[i]?.label?.message}>
                    <Input placeholder="e.g. GST 18%" {...register(`tax.rates.${i}.label`)} />
                  </FormField>
                  <Controller
                    control={control}
                    name={`tax.rates.${i}.percentBp`}
                    render={({ field }) => (
                      <FormField label={`Rate ${i + 1} percentage`} hideLabel error={rateErrors?.[i]?.percentBp?.message}>
                        <PercentInput value={field.value} onValueChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} locale={settings.locale} />
                      </FormField>
                    )}
                  />
                  <label className="flex min-h-control items-center gap-2 text-sm text-fg">
                    <input
                      type="radio"
                      name="default-rate"
                      className="size-4 accent-[var(--ink)]"
                      checked={isDefault}
                      onChange={() => setValue('tax.defaultRateId', f.id, { shouldDirty: true })}
                    />
                    Default
                  </label>
                  <IconButton
                    label={`Remove rate ${i + 1}`}
                    icon={<Trash2 />}
                    disabled={isDefault}
                    disabledReason="Choose another default rate first."
                    onClick={() => rates.remove(i)}
                  />
                </div>
              );
            })}
            {(errors.tax?.rates?.root?.message || errors.tax?.rates?.message || errors.tax?.defaultRateId?.message) && (
              <p className="flex items-center gap-1.5 text-sm font-medium text-danger-text">
                <AlertCircle className="size-4" aria-hidden="true" />
                {errors.tax?.rates?.root?.message ?? errors.tax?.rates?.message ?? errors.tax?.defaultRateId?.message}
              </p>
            )}
            <Button
              variant="subtle"
              size="sm"
              className="self-start"
              leftIcon={<Plus className="size-4" />}
              disabled={rates.fields.length >= 10}
              disabledReason="Up to 10 rates."
              onClick={() => rates.append({ id: `rate-${crypto.randomUUID().slice(0, 8)}`, label: '', percentBp: 0 })}
            >
              Add rate
            </Button>
          </fieldset>
        )}
      </FieldGroup>

      <FieldGroup title="Payment methods" description="Offered at the POS when taking payments and refunds. There’s no card terminal integration; staff record how the customer paid.">
        <div className="flex flex-col gap-2">
          {methods.fields.map((f, i) => (
            <div key={f.id} className="flex items-start gap-2">
              <FormField label={`Payment method ${i + 1}`} hideLabel error={(errors.paymentMethods?.[i] as { message?: string } | undefined)?.message} className="flex-1 sm:max-w-sm">
                <Input {...register(`paymentMethods.${i}.name`)} />
              </FormField>
              <IconButton label={`Remove ${f.name || `method ${i + 1}`}`} icon={<Trash2 />} disabled={methods.fields.length <= 1} disabledReason="Keep at least one payment method." onClick={() => methods.remove(i)} />
            </div>
          ))}
          {(methodsError?.message || methodsError?.root?.message) && (
            <p className="flex items-center gap-1.5 text-sm font-medium text-danger-text">
              <AlertCircle className="size-4" aria-hidden="true" />
              {methodsError.message ?? methodsError.root?.message}
            </p>
          )}
          <Button variant="subtle" size="sm" className="self-start" leftIcon={<Plus className="size-4" />} disabled={methods.fields.length >= 12} disabledReason="Up to 12 methods." onClick={() => methods.append({ name: '' })}>
            Add payment method
          </Button>
        </div>
      </FieldGroup>

      <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save tax and currency" onDiscard={() => reset(valuesOf(settings))} />
    </form>
  );
}
