'use client';

import { createContext, useContext, useId, type AriaAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { overlay, shake } from '@/lib/motion';

interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/** Controls call this to pick up id, aria-describedby and aria-invalid from a surrounding FormField. */
export function useFormField(own: { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: AriaAttributes['aria-invalid']; required?: boolean; invalid?: boolean }) {
  const ctx = useContext(FieldContext);
  const invalid = own.invalid ?? ((own['aria-invalid'] !== undefined && own['aria-invalid'] !== false && own['aria-invalid'] !== 'false') || ctx?.invalid === true);
  return {
    id: own.id ?? ctx?.id,
    'aria-describedby': [own['aria-describedby'], ctx?.describedBy].filter(Boolean).join(' ') || undefined,
    'aria-invalid': invalid || undefined,
    required: own.required ?? ctx?.required,
  };
}

export interface FormFieldProps {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  /** Error message. Shown with an icon so colour is never the only signal. */
  error?: string;
  required?: boolean;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
  id?: string;
  className?: string;
}

export function FormField({ label, children, hint, error, required = false, hideLabel, id, className }: FormFieldProps) {
  const auto = useId();
  const fieldId = id ?? `field-${auto}`;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider value={{ id: fieldId, describedBy, invalid: Boolean(error), required }}>
      <div className={cn('flex flex-col gap-field-gap', className)}>
        <label htmlFor={fieldId} className={cn('text-sm font-medium text-fg', hideLabel && 'sr-only')}>
          {label}
          {required && (
            <span className="ml-0.5 text-primary-text" aria-hidden="true">
              *
            </span>
          )}
          {required && <span className="sr-only"> (required)</span>}
        </label>
        {children}
        {hint && !error && (
          <p id={hintId} className="text-sm text-fg-subtle">
            {hint}
          </p>
        )}
        <AnimatePresence initial={false}>
          {error && (
            <motion.p
              key={error}
              id={errorId}
              variants={overlay}
              initial="hidden"
              animate="show"
              exit="exit"
              className="flex items-start gap-1.5 text-sm font-medium text-danger-text"
            >
              <motion.span animate={shake} className="mt-px inline-flex shrink-0">
                <AlertCircle className="size-4" aria-hidden="true" />
              </motion.span>
              <span>
                <span className="sr-only">Error: </span>
                {error}
              </span>
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </FieldContext.Provider>
  );
}
