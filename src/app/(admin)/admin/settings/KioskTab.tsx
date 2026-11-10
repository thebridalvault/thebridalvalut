'use client';

import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Switch } from '@/components/ui/Switch';
import { KIOSK_IDLE_SECONDS, kioskSettingsSchema, type KioskSettingsInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

function valuesOf(s: SectionProps['settings']): KioskSettingsInput {
  return { showPrices: s.kiosk.showPrices, idleSeconds: s.kiosk.idleSeconds, exitPin: '' };
}

/** AD-08 Kiosk section (D-169, D-170). The PIN is write-only: leave it blank to keep the current one. */
export function KioskTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { control, register, handleSubmit, reset, formState } = useForm<KioskSettingsInput>({ resolver: zodResolver(kioskSettingsSchema), defaultValues: valuesOf(settings) });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);

  const onSubmit = handleSubmit(async (values) => {
    const patch = { kiosk: { showPrices: values.showPrices, idleSeconds: values.idleSeconds, ...(values.exitPin ? { exitPin: values.exitPin } : {}) } };
    if (await save(patch, 'Kiosk settings')) reset({ ...values, exitPin: '' });
  });

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <FieldGroup title="What customers see" description="The kiosk is a read-only catalogue. Customers make a wishlist and hand it to staff with a code.">
        <Controller
          control={control}
          name="showPrices"
          render={({ field }) => (
            <Switch
              label="Show prices on the kiosk"
              description="Rental and sale prices on cards and product pages. When off, customers see “Ask our team about prices” and can’t sort or filter by price."
              checked={field.value}
              onCheckedChange={field.onChange}
              onText="Shown"
              offText="Hidden"
            />
          )}
        />
      </FieldGroup>

      <FieldGroup title="Privacy" description="When nobody touches the kiosk for this long, it asks “Still browsing?” and, 10 seconds later, clears the wishlist and returns to the welcome screen.">
        <FormField label="Idle time before the warning" hint={`In seconds, ${KIOSK_IDLE_SECONDS.min} to ${KIOSK_IDLE_SECONDS.max}.`} error={errors.idleSeconds?.message} required className="max-w-xs">
          <Input type="number" inputMode="numeric" min={KIOSK_IDLE_SECONDS.min} max={KIOSK_IDLE_SECONDS.max} step={1} className="tabular" {...register('idleSeconds', { valueAsNumber: true })} />
        </FormField>
      </FieldGroup>

      <FieldGroup title="Staff exit PIN" description="Staff press and hold the top-left corner of the kiosk for two seconds, then type this PIN to leave kiosk mode.">
        <FormField
          label={settings.kiosk.exitPinSet ? 'New PIN' : 'PIN'}
          hint={settings.kiosk.exitPinSet ? '4 to 8 digits. Leave blank to keep the current PIN.' : '4 to 8 digits. Until one is set, staff can’t leave kiosk mode.'}
          error={errors.exitPin?.message}
          className="max-w-xs"
        >
          <PasswordInput inputMode="numeric" autoComplete="new-password" maxLength={8} className="tabular" {...register('exitPin')} />
        </FormField>
      </FieldGroup>

      <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save kiosk settings" onDiscard={() => reset(valuesOf(settings))} />
    </form>
  );
}
