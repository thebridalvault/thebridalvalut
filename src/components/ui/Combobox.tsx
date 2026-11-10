'use client';

import { forwardRef, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { overlay } from '@/lib/motion';
import { useFormField } from './FormField';
import { controlBase } from './styles';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: ComboboxOption[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  /**
   * Provide to filter on the caller's side (e.g. a server search). When omitted the
   * component filters `options` by label.
   */
  onInputChange?: (text: string) => void;
  placeholder?: string;
  loading?: boolean;
  emptyText?: ReactNode;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  required?: boolean;
  className?: string;
}

/** ARIA 1.2 editable combobox with list autocomplete. */
export const Combobox = forwardRef<HTMLInputElement, ComboboxProps>(function Combobox(
  { options, value, onValueChange, onInputChange, placeholder, loading, emptyText = 'No matches', disabled, invalid, id, required, className },
  ref
) {
  const field = useFormField({ id, required, invalid });
  const listId = `${useId()}-list`;
  const selected = options.find((o) => o.value === value) ?? null;
  const [text, setText] = useState<string | null>(null); // null = showing the selected label
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const query = text ?? '';
  const visible = useMemo(() => {
    if (onInputChange || !query) return options;
    const q = query.toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query, onInputChange]);

  const optionId = (i: number) => `${listId}-${i}`;

  function commit(o: ComboboxOption) {
    if (o.disabled) return;
    onValueChange(o.value);
    setText(null);
    setOpen(false);
  }

  function move(next: number) {
    if (!visible.length) return;
    const i = (next + visible.length) % visible.length;
    setActive(i);
    listRef.current?.querySelector(`#${CSS.escape(optionId(i))}`)?.scrollIntoView({ block: 'nearest' });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) setOpen(true);
        else move(active + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) setOpen(true);
        else move(active - 1);
        break;
      case 'Home':
        if (open) { e.preventDefault(); move(0); }
        break;
      case 'End':
        if (open) { e.preventDefault(); move(visible.length - 1); }
        break;
      case 'Enter': {
        const o = visible[active];
        if (open && o) { e.preventDefault(); commit(o); }
        break;
      }
      case 'Escape':
        if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        else if (text !== null) { setText(null); }
        break;
    }
  }

  return (
    <div className={cn('relative', className)}>
      <div className="relative flex items-center">
        <input
          ref={ref}
          {...field}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && visible[active] ? optionId(active) : undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={placeholder}
          value={text ?? selected?.label ?? ''}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
            onInputChange?.(e.target.value);
            if (!e.target.value) onValueChange(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => { setOpen(false); setText(null); }}
          onKeyDown={onKeyDown}
          className={cn(controlBase, 'h-control pl-3 pr-10 text-base')}
        />
        <span className="pointer-events-none absolute right-3 inline-flex text-fg-subtle" aria-hidden="true">
          {loading ? (
            <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="inline-flex">
              <Loader2 className="size-4" />
            </motion.span>
          ) : (
            <ChevronDown className="size-4" />
          )}
        </span>
      </div>
      <AnimatePresence>
        {open && !disabled && (
          <motion.ul
            ref={listRef}
            id={listId}
            role="listbox"
            variants={overlay}
            initial="hidden"
            animate="show"
            exit="exit"
            className="absolute inset-x-0 top-full z-overlay mt-1 max-h-72 overflow-auto rounded-md border border-line bg-surface py-1 shadow-lg"
          >
            {visible.length === 0 && (
              <li role="presentation" className="px-3 py-2.5 text-sm text-fg-subtle">
                {loading ? 'Searching…' : emptyText}
              </li>
            )}
            {visible.map((o, i) => {
              const isSelected = o.value === value;
              return (
                <li
                  key={o.value}
                  id={optionId(i)}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit(o)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex min-h-target cursor-pointer items-center gap-2 px-3 py-2 text-base',
                    i === active && 'bg-surface-hover',
                    isSelected && 'bg-primary-subtle',
                    o.disabled && 'cursor-not-allowed text-fg-disabled'
                  )}
                >
                  <Check className={cn('size-4 shrink-0', isSelected ? 'text-primary-text' : 'invisible')} aria-hidden="true" />
                  <span className="flex flex-col">
                    <span>{o.label}</span>
                    {o.description && <span className="text-sm text-fg-subtle">{o.description}</span>}
                  </span>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
});
