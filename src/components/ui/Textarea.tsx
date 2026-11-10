'use client';

import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { useFormField } from './FormField';
import { controlBase } from './styles';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, id, required, rows = 4, ...rest },
  ref
) {
  const field = useFormField({ id, required, invalid, 'aria-describedby': rest['aria-describedby'], 'aria-invalid': rest['aria-invalid'] });
  return <textarea ref={ref} rows={rows} {...rest} {...field} className={cn(controlBase, 'min-h-control px-3 py-2.5 text-base', className)} />;
});
