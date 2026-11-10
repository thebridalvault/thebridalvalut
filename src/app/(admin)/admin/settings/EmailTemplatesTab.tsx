'use client';

import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { EMAIL_TEMPLATES } from '@/lib/email-templates';
import { emailSettingsSchema, type EmailSettingsInput } from '@/validators/settings';
import { FieldGroup, SaveBar, useReportDirty, type SectionProps } from './shared';

type Template = (typeof EMAIL_TEMPLATES)[number];

export function EmailTemplatesTab({ settings, save, onDirtyChange, online }: SectionProps) {
  const { register, handleSubmit, reset, formState } = useForm<EmailSettingsInput>({ resolver: zodResolver(emailSettingsSchema), defaultValues: { emailSender: { ...settings.emailSender } } });
  const { errors, isDirty, isSubmitting } = formState;
  useReportDirty(isDirty, onDirtyChange);

  const onSubmit = handleSubmit(async (values) => {
    if (await save(values, 'Email sender')) reset(values);
  });

  const columns: DataTableColumn<Template>[] = [
    {
      id: 'name',
      header: 'Email',
      cell: (t) => (
        <span className="flex flex-col">
          <span className="font-medium">{t.name}</span>
          <span className="text-xs text-fg-subtle">{t.when}</span>
        </span>
      ),
    },
    { id: 'to', header: 'Sent to', cell: (t) => <Badge size="sm">{t.audience}</Badge> },
    {
      id: 'preview',
      header: <span className="sr-only">Preview</span>,
      align: 'right',
      cell: (t) => (
        <Link href={`/admin/settings/emails/${t.key}`} className={cn('inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium text-fg underline underline-offset-4', focusRing)} aria-label={`Preview ${t.name}`}>
          Preview <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <FieldGroup title="Sender" description="Customers see this name and address on every email.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="From name" error={errors.emailSender?.fromName?.message} required>
              <Input {...register('emailSender.fromName')} />
            </FormField>
            <FormField label="From address" hint="Must be a domain set up with the email provider." error={errors.emailSender?.fromAddress?.message} required>
              <Input type="email" inputMode="email" {...register('emailSender.fromAddress')} />
            </FormField>
          </div>
        </FieldGroup>
        <SaveBar dirty={isDirty} saving={isSubmitting} online={online} saveLabel="Save sender" onDiscard={() => reset({ emailSender: { ...settings.emailSender } })} />
      </form>

      <FieldGroup title="Templates" description="Wording and previews arrive in Phase 9. No reminder emails are sent in this version.">
        <DataTable caption="Email templates" columns={columns} rows={[...EMAIL_TEMPLATES]} getRowId={(t) => t.key} pageSize={10} />
      </FieldGroup>
    </div>
  );
}
