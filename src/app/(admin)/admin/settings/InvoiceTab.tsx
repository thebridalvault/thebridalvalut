'use client';

import { useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { useStoreToday } from '@/hooks/useStoreToday';
import { docNumber } from '@/lib/doc-numbers';
import { invoiceSettingsSchema, type InvoiceSettingsInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

function valuesOf(s: SectionProps['settings']): InvoiceSettingsInput {
  return { invoice: { ...s.invoice }, terms: { ...s.terms } };
}

export function InvoiceTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const min = settings.invoiceMinNextNumber;
  // The server enforces this too (INVOICE_NUMBER_TOO_LOW); checking here gives the message at the field.
  const schema = useMemo(
    () =>
      invoiceSettingsSchema.superRefine((v, ctx) => {
        if (v.invoice.nextNumber < min) ctx.addIssue({ code: 'custom', path: ['invoice', 'nextNumber'], message: `Use ${min} or higher. Lower numbers have already been issued.` });
      }),
    [min]
  );
  const { control, register, handleSubmit, reset, formState } = useForm<InvoiceSettingsInput>({ resolver: zodResolver(schema), defaultValues: valuesOf(settings) });
  const { errors, isDirty, isSubmitting, dirtyFields } = formState;
  useReportDirty(isDirty, onDirtyChange);
  const [prefix, nextNumber, resetsYearly, bookingPrefix, receiptPrefix] = useWatch({ control, name: ['invoice.prefix', 'invoice.nextNumber', 'invoice.resetsYearly', 'invoice.bookingPrefix', 'invoice.receiptPrefix'] });
  const year = useStoreToday(settings.timezone)?.slice(0, 4) ?? '';
  const numbering = { prefix: prefix || '', bookingPrefix: bookingPrefix || '', receiptPrefix: receiptPrefix || '', resetsYearly };
  const preview = docNumber(numbering, 'invoice', year, nextNumber);
  const termsChanged = Boolean(dirtyFields.terms?.text);

  const onSubmit = handleSubmit(async (values) => {
    if (await save(values, 'Invoice settings')) reset(values);
  });

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <FieldGroup title="Numbers" description="Sales, bookings and rental receipts each have their own series. Numbers are never reused, even for voided invoices.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Sale invoice prefix" hint="2 to 8 letters or digits." error={errors.invoice?.prefix?.message} required>
            <Input className="uppercase" autoCapitalize="characters" {...register('invoice.prefix')} />
          </FormField>
          <FormField label="Next number" hint={`Can only go up. ${min > 1 ? `${min - 1} ${min - 1 === 1 ? 'invoice has' : 'invoices have'} been issued this year.` : 'No invoices yet this year.'}`} error={errors.invoice?.nextNumber?.message} required>
            <Input type="number" inputMode="numeric" min={min} step={1} className="tabular" {...register('invoice.nextNumber', { valueAsNumber: true })} />
          </FormField>
        </div>
        <Controller
          control={control}
          name="invoice.resetsYearly"
          render={({ field }) => (
            <Switch label="Start from 1 each year" description="Adds the year to every number, so numbers stay unique." checked={field.value} onCheckedChange={field.onChange} />
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Booking prefix" hint="Bookings get a reference number, not a bill." error={errors.invoice?.bookingPrefix?.message} required>
            <Input className="uppercase" autoCapitalize="characters" {...register('invoice.bookingPrefix')} />
          </FormField>
          <FormField label="Rental receipt prefix" hint="One receipt each time money is taken on a rental." error={errors.invoice?.receiptPrefix?.message} required>
            <Input className="uppercase" autoCapitalize="characters" {...register('invoice.receiptPrefix')} />
          </FormField>
        </div>
        <p className="text-sm text-fg-secondary" aria-live="polite">
          Next sale invoice: <span className="font-medium tabular text-fg">{preview}</span> · bookings look like{' '}
          <span className="font-medium tabular text-fg">{docNumber(numbering, 'booking', year, 1)}</span>, receipts like{' '}
          <span className="font-medium tabular text-fg">{docNumber(numbering, 'receipt', year, 1)}</span>
        </p>
      </FieldGroup>

      <FieldGroup title="Rental terms" description="Printed on booking slips and rental receipts. Customers accept them at checkout.">
        <FormField
          label="Terms text"
          hint={termsChanged ? `Saving creates version ${settings.terms.version + 1}. Bookings already made keep the version their customer accepted.` : `Version ${settings.terms.version}.`}
          error={errors.terms?.text?.message}
          required
        >
          <Textarea rows={10} {...register('terms.text')} />
        </FormField>
      </FieldGroup>

      <FieldGroup title="Refund policy" description="Printed on every invoice, receipt and booking slip, for sales and rentals. Leave it empty to print none.">
        <FormField label="Policy text" hint="Changing it doesn’t create a new terms version." error={errors.terms?.refundPolicy?.message}>
          <Textarea rows={4} {...register('terms.refundPolicy')} />
        </FormField>
      </FieldGroup>

      <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save invoice settings" onDiscard={() => reset(valuesOf(settings))} />
    </form>
  );
}
