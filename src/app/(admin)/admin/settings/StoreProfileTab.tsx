'use client';

import { useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { formatMoney } from '@/lib/money';
import { storeProfileSchema, type StoreProfileInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

const LOCALES = ['en-IN', 'en-GB', 'en-US', 'en-AE', 'en-SG', 'en-AU', 'en-CA'];

function profileOf(s: SectionProps['settings']): StoreProfileInput {
  return { storeName: s.storeName, address: s.address, phone: s.phone, email: s.email, taxId: s.taxId ?? '', timezone: s.timezone, locale: s.locale };
}

export function StoreProfileTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { register, handleSubmit, reset, control, formState } = useForm<StoreProfileInput>({ resolver: zodResolver(storeProfileSchema), defaultValues: profileOf(settings) });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);

  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone');
    return (all.includes(settings.timezone) ? all : [settings.timezone, ...all]).map((z) => ({ value: z, label: z.replace(/_/g, ' ') }));
  }, [settings.timezone]);
  const names = useMemo(() => new Intl.DisplayNames(['en'], { type: 'language' }), []);
  const locale = useWatch({ control, name: 'locale' });
  const sample = `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 8)))} · ${formatMoney(12500000, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale })}`;

  const onSubmit = handleSubmit(async (values) => {
    if (await save(values, 'Store profile')) reset(values);
  });

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <FieldGroup title="Store details" description="Printed on invoices and shown on the kiosk.">
        <FormField label="Store name" error={errors.storeName?.message} required>
          <Input {...register('storeName')} />
        </FormField>
        <FormField label="Address" error={errors.address?.message} required>
          <Textarea rows={3} {...register('address')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Phone" error={errors.phone?.message} required>
            <Input type="tel" inputMode="tel" {...register('phone')} />
          </FormField>
          <FormField label="Email" error={errors.email?.message} required>
            <Input type="email" inputMode="email" {...register('email')} />
          </FormField>
        </div>
        <FormField label="Tax registration number" hint="Optional. For example your GSTIN; printed on invoices when set." error={errors.taxId?.message}>
          <Input {...register('taxId')} className="uppercase" />
        </FormField>
      </FieldGroup>

      <FieldGroup title="Time and format" description="“Today” for pickups, returns and reports follows the store’s timezone.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Timezone" error={errors.timezone?.message} hint="Changing this moves the start of each day." required>
            <Select options={zones} {...register('timezone')} />
          </FormField>
          <FormField label="Number and date format" hint={`Looks like: ${sample}`} error={errors.locale?.message} required>
            <Select options={LOCALES.map((l) => ({ value: l, label: `${names.of(l) ?? l}` }))} {...register('locale')} />
          </FormField>
        </div>
      </FieldGroup>

      <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save store profile" onDiscard={() => reset(profileOf(settings))} />
    </form>
  );
}
