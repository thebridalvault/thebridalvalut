'use client';

import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useFormField } from './FormField';
import { controlBase } from './styles';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Decorative icon on the left (aria-hidden). */
  leftIcon?: ReactNode;
  /** Trailing content, e.g. a unit, clear button or spinner. */
  rightSlot?: ReactNode;
  /** Mark invalid without a FormField (FormField sets this automatically). */
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { leftIcon, rightSlot, invalid, className, id, required, ...rest },
  ref
) {
  const field = useFormField({ id, required, invalid, 'aria-describedby': rest['aria-describedby'], 'aria-invalid': rest['aria-invalid'] });
  return (
    <div className="relative flex items-center">
      {leftIcon && (
        <span className="pointer-events-none absolute left-3 inline-flex text-fg-subtle [&>svg]:size-4" aria-hidden="true">
          {leftIcon}
        </span>
      )}
      <input
        ref={ref}
        {...rest}
        {...field}
        className={cn(controlBase, 'h-control px-3 text-base', leftIcon && 'pl-9', rightSlot && 'pr-10', className)}
      />
      {rightSlot && <span className="absolute right-2 inline-flex items-center text-fg-subtle">{rightSlot}</span>}
    </div>
  );
});
