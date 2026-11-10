'use client';

import { forwardRef, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useFormField } from './FormField';
import { controlBase } from './styles';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  options: SelectOption[];
  /** Adds an empty first option. */
  placeholder?: string;
  invalid?: boolean;
}

/** Native select: best keyboard, screen-reader and touch behaviour on POS tablets and the kiosk. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { options, placeholder, invalid, className, id, required, ...rest },
  ref
) {
  const field = useFormField({ id, required, invalid, 'aria-describedby': rest['aria-describedby'], 'aria-invalid': rest['aria-invalid'] });
  return (
    <div className="relative flex items-center">
      <select ref={ref} {...rest} {...field} className={cn(controlBase, 'h-control appearance-none pl-3 pr-10 text-base', className)}>
        {placeholder !== undefined && (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 size-4 text-fg-subtle" aria-hidden="true" />
    </div>
  );
});
