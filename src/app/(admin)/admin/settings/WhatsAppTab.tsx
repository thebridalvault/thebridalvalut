'use client';

import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Send } from 'lucide-react';
import { z } from 'zod';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toast';
import { useQuery } from '@/hooks/useQuery';
import { NOTIFICATION_TYPE_LABEL, NOTIFICATION_TYPES, WHATSAPP_LANGUAGE_LABEL, WHATSAPP_LANGUAGES } from '@/lib/notifications/constants';
import { NOTIFICATION_TEMPLATES } from '@/lib/notifications/templates';
import { api, errorMessage, type WhatsAppTemplateStatusDTO } from '@/services';
import { defaultLanguageChosen, whatsappSettingsBase, type WhatsAppSettings } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

/* The form edits opt-out words as one line and template names as optional text fields. */
const formSchema = whatsappSettingsBase
  .extend({
    optOutWords: z.string().trim().min(1, 'Keep at least one opt-out word.'),
    templateNames: z.record(z.string(), z.string().trim().regex(/^([a-z0-9_]{1,512})?$/, 'Lowercase letters, digits and underscores, as in Meta’s template list.')),
  })
  .refine(defaultLanguageChosen, { message: 'The default language must be one of the chosen languages.', path: ['defaultLanguage'] });
type FormValues = z.infer<typeof formSchema>;

function valuesOf(s: SectionProps['settings']): FormValues {
  const w = s.whatsapp;
  return { ...w, supportPhone: w.supportPhone ?? '', optOutWords: w.optOutWords.join(', '), templateNames: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, w.templateNames?.[t] ?? ''])) };
}

function toSettings(v: FormValues): WhatsAppSettings {
  return {
    ...v,
    optOutWords: [...new Set(v.optOutWords.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 20),
    templateNames: Object.fromEntries(Object.entries(v.templateNames).filter(([, name]) => name)),
  };
}

const TEMPLATE_STATUS_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { APPROVED: 'success', PENDING: 'warning', IN_APPEAL: 'warning', REJECTED: 'danger', PAUSED: 'danger', DISABLED: 'danger' };

/**
 * Settings › WhatsApp (docs/whatsapp/plan.md §9): customer bills, receipts and reminders on
 * WhatsApp. Saving needs a recent password (step-up, as every settings save). The reminder times,
 * quiet hours and overdue cadence decide how many paid messages go out (§11).
 */
export function WhatsAppTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { toast } = useToast();
  const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: valuesOf(settings) });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);
  const languages = useWatch({ control, name: 'languages' });
  const templates = useQuery('wa:templates', () => api.notifications.templates());
  const [testing, setTesting] = useState(false);

  const onSubmit = handleSubmit(async (values) => {
    if (await save({ whatsapp: toSettings(values) }, 'WhatsApp settings')) reset(values);
  });

  async function sendTest() {
    setTesting(true);
    try {
      const r = await api.notifications.sendTest();
      if (r.status === 'sent') toast({ tone: 'success', title: 'Test message sent', description: `To your number ending ${r.phoneLast4}. It uses the “payment received” template with sample values.` });
      else if (r.status === 'no_phone') toast({ tone: 'error', title: 'No number to send to', description: 'Add your mobile number to your account first.' });
      else if (r.status === 'skipped_not_allowed') toast({ tone: 'info', title: 'Not sent: test mode', description: `This server only messages numbers on WHATSAPP_TEST_ALLOWLIST. Add the number ending ${r.phoneLast4}.` });
      else toast({ tone: 'error', title: 'Test message failed', description: r.error?.text });
    } catch (e) {
      toast({ tone: 'error', title: 'Test message failed', description: errorMessage(e) });
    } finally {
      setTesting(false);
    }
  }

  const columns: DataTableColumn<WhatsAppTemplateStatusDTO>[] = [
    { id: 'name', header: 'Template', cell: (t) => <span className="font-mono text-xs">{t.name}</span> },
    { id: 'language', header: 'Language', cell: (t) => t.language },
    { id: 'status', header: 'Meta status', cell: (t) => <Badge tone={TEMPLATE_STATUS_TONE[t.status] ?? 'neutral'} size="sm">{t.status.toLowerCase().replace(/_/g, ' ')}</Badge> },
    { id: 'reason', header: 'Note', cell: (t) => t.reason ?? '' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <FieldGroup title="Messages to customers" description="Bills, payment receipts, pickup and return reminders, overdue notices, return and cancellation messages go on WhatsApp to customers who agreed. Staff emails are not affected.">
          <Controller
            control={control}
            name="enabled"
            render={({ field }) => (
              <Switch
                label="Send customer messages on WhatsApp"
                description="Turn on once Meta has approved the message templates (docs/whatsapp/setup-guide.md). While off, nothing goes out on WhatsApp."
                checked={field.value}
                onCheckedChange={field.onChange}
                onText="On"
                offText="Off"
              />
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Country for local numbers" hint="Two letters, e.g. IN. A number typed without a country code is read as this country’s." error={errors.defaultCountry?.message} required>
              <Input maxLength={2} className="uppercase" autoComplete="off" {...register('defaultCountry', { setValueAs: (v: string) => v.trim().toUpperCase() })} />
            </FormField>
            <FormField label="Phone number in messages" hint="Customers are told to call this. Empty uses the store phone." error={errors.supportPhone?.message}>
              <Input type="tel" inputMode="tel" autoComplete="off" {...register('supportPhone')} />
            </FormField>
          </div>
          <Controller
            control={control}
            name="emailFallback"
            render={({ field }) => (
              <Switch
                label="Email when WhatsApp can’t be used"
                description="When a customer hasn’t agreed, has no valid number, or a message fails, send the matching email instead (to customers with an email on file). Staff can also email a bill by hand while this is on."
                checked={field.value}
                onCheckedChange={field.onChange}
                onText="On"
                offText="Off"
              />
            )}
          />
        </FieldGroup>

        <FieldGroup title="Languages" description="One approved template per language in Meta. Customers get the default language.">
          <Controller
            control={control}
            name="languages"
            render={({ field }) => (
              <fieldset className="flex flex-wrap gap-x-6">
                <legend className="sr-only">Languages with approved templates</legend>
                {WHATSAPP_LANGUAGES.map((l) => (
                  <Checkbox
                    key={l}
                    label={WHATSAPP_LANGUAGE_LABEL[l]}
                    checked={field.value.includes(l)}
                    onChange={(e) => field.onChange(e.currentTarget.checked ? [...field.value, l] : field.value.filter((x) => x !== l))}
                  />
                ))}
              </fieldset>
            )}
          />
          {errors.languages?.message && <p className="text-sm font-medium text-danger-text" role="alert">{errors.languages.message}</p>}
          <FormField label="Default language" error={errors.defaultLanguage?.message} className="max-w-xs" required>
            <Select options={(languages.length ? languages : [...WHATSAPP_LANGUAGES]).map((l) => ({ value: l, label: WHATSAPP_LANGUAGE_LABEL[l] }))} {...register('defaultLanguage')} />
          </FormField>
        </FieldGroup>

        <FieldGroup title="Reminders" description="Times are the store’s clock. Each delivered message is billed by Meta, so fewer reminders cost less.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Pickup reminder: days before" hint="0 sends it on the morning of the pickup day." error={errors.pickupReminder?.daysBefore?.message}>
              <Input type="number" inputMode="numeric" min={0} max={7} className="tabular" {...register('pickupReminder.daysBefore', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Pickup reminder: time" error={errors.pickupReminder?.at?.message}>
              <Input type="time" className="tabular" {...register('pickupReminder.at')} />
            </FormField>
            <FormField label="Return reminder: days before" hint="0 sends it on the morning of the return day." error={errors.returnReminder?.daysBefore?.message}>
              <Input type="number" inputMode="numeric" min={0} max={7} className="tabular" {...register('returnReminder.daysBefore', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Return and overdue reminders: time" error={errors.returnReminder?.at?.message}>
              <Input type="time" className="tabular" {...register('returnReminder.at')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Overdue: daily for (days)" hint="After the due day, with that day’s late fees." error={errors.overdue?.dailyFor?.message}>
              <Input type="number" inputMode="numeric" min={0} max={30} className="tabular" {...register('overdue.dailyFor', { valueAsNumber: true })} />
            </FormField>
            <FormField label="Then every (days)" error={errors.overdue?.thenEvery?.message}>
              <Input type="number" inputMode="numeric" min={1} max={30} className="tabular" {...register('overdue.thenEvery', { valueAsNumber: true })} />
            </FormField>
            <FormField label="At most (messages)" hint="0 sends no overdue reminders." error={errors.overdue?.max?.message}>
              <Input type="number" inputMode="numeric" min={0} max={30} className="tabular" {...register('overdue.max', { valueAsNumber: true })} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Quiet hours from" hint="Nothing is sent in quiet hours; messages wait until they end. The same time twice means none." error={errors.quietHours?.start?.message}>
              <Input type="time" className="tabular" {...register('quietHours.start')} />
            </FormField>
            <FormField label="Quiet hours until" error={errors.quietHours?.end?.message}>
              <Input type="time" className="tabular" {...register('quietHours.end')} />
            </FormField>
          </div>
        </FieldGroup>

        <FieldGroup title="Opting out" description="A customer who sends exactly one of these words is opted out at once and their waiting messages are cancelled.">
          <FormField label="Opt-out words" hint="Separated by commas. Any capitals." error={errors.optOutWords?.message} required>
            <Input autoComplete="off" {...register('optOutWords')} />
          </FormField>
        </FieldGroup>

        <FieldGroup title="Template names" description="Only if a template was submitted to Meta under another name. Empty uses the standard name.">
          <div className="grid gap-4 sm:grid-cols-2">
            {NOTIFICATION_TYPES.map((t) => (
              <FormField key={t} label={NOTIFICATION_TYPE_LABEL[t]} error={errors.templateNames?.[t]?.message}>
                <Input autoComplete="off" placeholder={NOTIFICATION_TEMPLATES[t].name} className="font-mono text-sm" {...register(`templateNames.${t}`)} />
              </FormField>
            ))}
          </div>
        </FieldGroup>

        <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save WhatsApp settings" onDiscard={() => reset(valuesOf(settings))} />
      </form>

      <FieldGroup title="Templates at Meta" description="What Meta last said about each template. Only approved templates can be sent.">
        <DataTable
          caption="WhatsApp templates"
          columns={columns}
          rows={templates.data ?? []}
          getRowId={(t) => `${t.name}-${t.language}`}
          loading={templates.pending}
          empty={{ title: 'No status from Meta yet', description: 'Statuses arrive through the webhook after the templates are submitted.' }}
        />
      </FieldGroup>

      <FieldGroup title="Test" description="Sends a sample “payment received” message to the mobile number on your own account. Outside production only numbers on the allowlist receive it.">
        <div>
          <Button variant="outline" leftIcon={<Send className="size-4" />} loading={testing} onClick={() => void sendTest()} disabled={!online} disabledReason="You’re offline.">
            Send a test message to my number
          </Button>
        </div>
      </FieldGroup>
    </div>
  );
}
