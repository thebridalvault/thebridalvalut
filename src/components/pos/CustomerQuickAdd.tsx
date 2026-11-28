'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { UserPlus } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { useOnline } from '@/hooks/useOnline';
import { invalidate } from '@/hooks/useQuery';
import { api, errorMessage, isApiError, type CustomerDTO } from '@/services';
import { applyFieldErrors } from '@/services/errors';
import { MEASUREMENT_FIELDS, customerCreateSchema, type CustomerCreateData, type CustomerCreateInput } from '@/validators/customer';
import { usePosCart } from '@/stores/usePosCart';
import type { NewCustomerPrefill } from './CustomerPanel';

export interface CustomerQuickAddProps {
  open: boolean;
  /** Search text to start from (digits become the phone, anything else the name), or a kiosk list's name and phone (D-186). */
  prefill: string | NewCustomerPrefill;
  onOpenChange: (open: boolean) => void;
}

const optionalNumber = (v: unknown) => (v === '' || v === null || v === undefined ? undefined : Number(v));

/** Quick add (POST /api/customers, D-125): name and phone, optional email and measurements. */
/** Fields the server's VALIDATION_FAILED issues can point at on this form. */
const QUICK_ADD_FIELDS = ['name', 'phone', 'email', 'notes'] as const;

export function CustomerQuickAdd({ open, prefill, onOpenChange }: CustomerQuickAddProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="New customer" description="Name and phone are enough. Measurements help with fittings.">
      {open && <QuickAddForm prefill={prefill} onDone={() => onOpenChange(false)} />}
    </Drawer>
  );
}

function QuickAddForm({ prefill, onDone }: { prefill: string | NewCustomerPrefill; onDone: () => void }) {
  const online = useOnline();
  const setCustomer = usePosCart((s) => s.setCustomer);
  const [formError, setFormError] = useState<string | null>(null);
  const [existing, setExisting] = useState<CustomerDTO | null>(null);
  const fromText = typeof prefill === 'string' ? prefill : '';
  const looksLikePhone = /^[+\d\s()-]{4,}$/.test(fromText);
  const start = typeof prefill === 'string' ? { name: looksLikePhone ? '' : prefill, phone: looksLikePhone ? prefill : '' } : { name: prefill.name ?? '', phone: prefill.phone ?? '' };
  const { register, handleSubmit, setError, setFocus, formState } = useForm<CustomerCreateInput, unknown, CustomerCreateData>({
    resolver: zodResolver(customerCreateSchema),
    defaultValues: { ...start, email: '', notes: '' },
  });
  const { errors, isSubmitting } = formState;

  const submit = handleSubmit(async (input) => {
    setFormError(null);
    setExisting(null);
    try {
      const { customer } = await api.customers.create(input);
      void invalidate('pos:customers:');
      setCustomer(customer);
      onDone();
    } catch (e) {
      if (isApiError(e, 'DUPLICATE_PHONE')) {
        setError('phone', { message: e.message });
        setFocus('phone');
        const found = await api.customers.list({ q: input.phone, pageSize: 5 }).catch(() => null);
        setExisting(found?.items.find((c) => c.id === e.details?.customerId) ?? null);
      } else if (!applyFieldErrors(e, setError, QUICK_ADD_FIELDS)) setFormError(errorMessage(e));
    }
  });

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      {formError && <Alert tone="error">{formError}</Alert>}
      {existing && (
        <Alert
          tone="info"
          title={`${existing.name} already has this number`}
          action={
            <Button size="sm" variant="dark" onClick={() => { setCustomer(existing); onDone(); }}>
              Use {existing.name}
            </Button>
          }
        >
          {[existing.phone, existing.email].filter(Boolean).join(' · ')}
        </Alert>
      )}
      <FormField label="Name" error={errors.name?.message} required>
        <Input autoComplete="off" autoFocus={!looksLikePhone} {...register('name')} />
      </FormField>
      <FormField label="Phone" error={errors.phone?.message} required hint="Staff find customers by this number.">
        <Input type="tel" inputMode="tel" autoComplete="off" autoFocus={looksLikePhone} {...register('phone')} />
      </FormField>
      <FormField label="Email" error={errors.email?.message} hint="Optional. For invoices and booking confirmations.">
        <Input type="email" inputMode="email" autoComplete="off" {...register('email')} />
      </FormField>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-fg">Measurements (cm, optional)</legend>
        <div className="grid grid-cols-2 gap-3">
          {MEASUREMENT_FIELDS.map((f) => (
            <FormField key={f.key} label={f.label} error={errors.measurements?.[f.key]?.message}>
              <Input inputMode="decimal" autoComplete="off" {...register(`measurements.${f.key}`, { setValueAs: optionalNumber })} />
            </FormField>
          ))}
        </div>
      </fieldset>
      <FormField label="Notes" error={errors.notes?.message} hint="Event date, fitting preferences.">
        <Textarea rows={3} {...register('notes')} />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="dark" leftIcon={<UserPlus className="size-4" />} loading={isSubmitting} loadingText="Saving" disabled={!online} disabledReason="You’re offline. New customers need a connection.">
          Add and use
        </Button>
      </div>
    </form>
  );
}
