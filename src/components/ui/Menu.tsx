'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { overlay } from '@/lib/motion';

export type MenuEntry =
  | {
      type?: 'item';
      id: string;
      label: ReactNode;
      icon?: ReactNode;
      /** Navigates instead of calling onSelect. */
      href?: string;
      onSelect?: () => void;
      disabled?: boolean;
      /** Shown under the label. For a disabled item, say why (colour-system rule 6). */
      description?: ReactNode;
    }
  | { type: 'separator'; id: string }
  | { type: 'label'; id: string; label: ReactNode };

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface MenuProps {
  /** Render the trigger and spread the props onto a button (IconButton, Button or native). */
  trigger: (props: MenuTriggerProps) => ReactNode;
  items: MenuEntry[];
  /** Accessible name for the menu, e.g. "Actions for Priya Sharma". */
  label: string;
  align?: 'start' | 'end';
  className?: string;
}

type Item = Extract<MenuEntry, { type?: 'item' }>;
const isItem = (e: MenuEntry): e is Item => e.type === undefined || e.type === 'item';
const noSubscribe = () => () => {};

/**
 * Menu button (WAI-ARIA APG). Portalled with fixed positioning so table overflow can't
 * clip it. Arrow keys, Home/End, Esc and Tab behave as the pattern describes; disabled
 * items stay focusable so their reason can be read. Not for use inside a Modal (the
 * dialog makes outside content inert).
 */
export function Menu({ trigger, items, label, align = 'end', className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const isClient = useSyncExternalStore(noSubscribe, () => true, () => false);
  const actionable = items.filter(isItem);
  const indexOf = new Map(actionable.map((item, i) => [item.id, i]));

  function show(focus: 'first' | 'last' = 'first') {
    const r = triggerRef.current?.getBoundingClientRect();
    if (r) setPos(align === 'end' ? { top: r.bottom + 4, right: window.innerWidth - r.right } : { top: r.bottom + 4, left: r.left });
    setActive(focus === 'first' ? 0 : actionable.length - 1);
    setOpen(true);
  }

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.focus();
  }, [open, active, pos]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  function onMenuKeyDown(e: KeyboardEvent) {
    const n = actionable.length;
    if (e.key === 'ArrowDown') setActive((i) => (i + 1) % n);
    else if (e.key === 'ArrowUp') setActive((i) => (i - 1 + n) % n);
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') {
      setOpen(false);
      return;
    } else return;
    e.preventDefault();
  }

  function select(item: Item) {
    if (item.disabled) return;
    close(true);
    item.onSelect?.();
  }

  const triggerProps: MenuTriggerProps = {
    ref: triggerRef,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: () => (open ? close(false) : show()),
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show('first');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        show('last');
      }
    },
  };

  const itemClass = (disabled?: boolean) =>
    cn(
      'flex w-full min-h-target items-start gap-2.5 rounded-sm px-3 py-2 text-left text-sm outline-none',
      disabled ? 'cursor-not-allowed text-fg-disabled' : 'text-fg hover:bg-surface-hover focus:bg-surface-sunken',
      'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'
    );

  return (
    <>
      {trigger(triggerProps)}
      {isClient &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-label={label}
                variants={overlay}
                initial="hidden"
                animate="show"
                exit="exit"
                onKeyDown={onMenuKeyDown}
                style={{ top: pos.top, left: pos.left, right: pos.right }}
                className={cn('fixed z-modal min-w-56 max-w-80 rounded-md border border-line bg-surface p-1 shadow-lg', className)}
              >
                {items.map((entry) => {
                  if (entry.type === 'separator') return <div key={entry.id} role="separator" className="my-1 h-px bg-line" />;
                  if (entry.type === 'label') {
                    return (
                      <div key={entry.id} role="presentation" className="px-3 py-2 text-xs text-fg-subtle">
                        {entry.label}
                      </div>
                    );
                  }
                  const i = indexOf.get(entry.id)!;
                  const content = (
                    <>
                      {entry.icon && <span className="mt-0.5 inline-flex shrink-0 [&_svg]:size-4" aria-hidden="true">{entry.icon}</span>}
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium">{entry.label}</span>
                        {entry.description && <span className="text-xs text-fg-subtle">{entry.description}</span>}
                      </span>
                    </>
                  );
                  const common = {
                    role: 'menuitem' as const,
                    tabIndex: i === active ? 0 : -1,
                    'data-index': i,
                    'aria-disabled': entry.disabled || undefined,
                    onMouseEnter: () => setActive(i),
                    className: itemClass(entry.disabled),
                  };
                  return entry.href && !entry.disabled ? (
                    <Link key={entry.id} href={entry.href} {...common} onClick={() => close(false)}>
                      {content}
                    </Link>
                  ) : (
                    <button key={entry.id} type="button" {...common} onClick={() => select(entry)}>
                      {content}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
