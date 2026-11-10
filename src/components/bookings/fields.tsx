'use client';

import { useId, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { MoneyInput } from '@/components/ui/DecimalInput';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import { api, errorMessage } from '@/services';

/* Form fields shared by the booking action dialogs. */

/** Money in the store currency (minor units in and out). */
export function StoreMoneyField({
  label,
  value,
  onChange,
  hint,
  error,
  max,
  required,
  disabled,
  className,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  hint?: string;
  error?: string;
  /** Caps what can be typed; the hint should say why. */
  max?: number;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const { settings } = useStore();
  return (
    <FormField label={label} hint={hint} error={error} required={required} className={className}>
      <MoneyInput
        currency={settings?.currency ?? 'XXX'}
        minorDigits={settings?.currencyMinorDigits ?? 2}
        locale={settings?.locale}
        value={value}
        onValueChange={(v) => onChange(v === null || max === undefined ? v : Math.min(v, max))}
        disabled={disabled || !settings}
      />
    </FormField>
  );
}

/** A payment method from StoreSettings (never hard-coded). */
export function MethodField({ label = 'Method', value, onChange, methods, error, disabled }: { label?: string; value: string; onChange: (v: string) => void; methods: string[]; error?: string; disabled?: boolean }) {
  return (
    <FormField label={label} error={error} required>
      <Select options={methods.map((m) => ({ value: m, label: m }))} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder="Choose a method" />
    </FormField>
  );
}

/**
 * Condition photos (optional, D-159): picks images, uploads each at once, shows thumbnails
 * with remove. `onBusy` lets the dialog wait for uploads before it saves.
 */
export function PhotoPicker({ label, value, onChange, onBusy, max = 6 }: { label: string; value: string[]; onChange: Dispatch<SetStateAction<string[]>>; onBusy?: (busy: boolean) => void; max?: number }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, Math.max(0, max - value.length));
    setUploading((n) => n + list.length);
    onBusy?.(true);
    for (const file of list) {
      try {
        const { url } = await api.bookings.uploadPhoto(file);
        onChange((prev) => [...prev, url]);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    onBusy?.(false);
    if (input.current) input.current.value = '';
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="text-sm font-medium text-fg">
          {label} <span className="font-normal text-fg-subtle">(optional)</span>
        </label>
        <input ref={input} id={inputId} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => void add(e.target.files)} />
        <Button type="button" variant="outline" size="sm" leftIcon={<Camera className="size-4" />} onClick={() => input.current?.click()} disabled={value.length >= max} disabledReason={`Up to ${max} photos.`}>
          Add photos
        </Button>
        {uploading > 0 && (
          <span role="status" className="inline-flex items-center gap-1.5 text-sm text-fg-secondary">
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Uploading {uploading}…
          </span>
        )}
      </div>
      {error && <p className="text-sm font-medium text-danger-text">{error}</p>}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`${label}: ${value.length} added`}>
          {value.map((url, i) => (
            <li key={url} className="relative">
              {/* Private blob or signed URLs: next/image can't optimise them. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`${label} ${i + 1}`} className={cn('size-16 rounded-md border border-line object-cover')} />
              <IconButton label={`Remove photo ${i + 1}`} icon={<X />} size="sm" variant="dark" className="absolute -right-2 -top-2" onClick={() => onChange(value.filter((u) => u !== url))} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Thumbnails of saved photos (read-only). */
export function PhotoStrip({ urls, label }: { urls: string[]; label: string }) {
  if (!urls.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {urls.map((url, i) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noreferrer" className="block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`${label} ${i + 1}`} className="size-14 rounded-md border border-line object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
