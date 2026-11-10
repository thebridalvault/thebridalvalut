'use client';

import type { ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';

/** One row of list filters above a table (search first, then selects, then actions). */
export function FilterBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end gap-3">
      {children}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SearchFilter({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <FormField label={label} className="w-full sm:w-72">
      <Input
        type="search"
        placeholder={placeholder}
        leftIcon={<Search />}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rightSlot={value ? <IconButton label="Clear search" icon={<X />} size="sm" onClick={() => onChange('')} /> : undefined}
      />
    </FormField>
  );
}

export function SelectFilter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: SelectOption[] }) {
  return (
    <FormField label={label} className="w-full sm:w-48">
      <Select value={value} onChange={(e) => onChange(e.target.value)} options={options} />
    </FormField>
  );
}
