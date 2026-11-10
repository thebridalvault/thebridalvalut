'use client';

import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { modal, overlay } from '@/lib/motion';
import { IconButton } from './IconButton';

export type ModalSize = 'sm' | 'md' | 'lg';

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Action row, right-aligned. */
  footer?: ReactNode;
  size?: ModalSize;
  /** Hide the corner close button (Esc still closes unless `dismissible` is false). */
  hideClose?: boolean;
  /** When false, Esc and outside clicks do nothing (e.g. while a payment is submitting). */
  dismissible?: boolean;
  /** Called when the dialog opens; prevent default to choose your own initial focus. */
  onOpenAutoFocus?: (e: Event) => void;
  className?: string;
}

const sizeClass: Record<ModalSize, string> = { sm: 'max-w-modal-sm', md: 'max-w-modal-md', lg: 'max-w-modal-lg' };

/** Shared scrim: the wrapper fades, the inner layer carries the tint. */
export function Scrim() {
  return (
    <Dialog.Overlay asChild forceMount>
      <motion.div variants={overlay} initial="hidden" animate="show" exit="exit" className="fixed inset-0 z-overlay">
        <div className="absolute inset-0 bg-ink opacity-50" />
      </motion.div>
    </Dialog.Overlay>
  );
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  hideClose,
  dismissible = true,
  onOpenAutoFocus,
  className,
}: ModalProps) {
  const block = (e: Event) => {
    if (!dismissible) e.preventDefault();
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Scrim />
            <div className="fixed inset-0 z-modal flex items-end justify-center p-4 sm:items-center">
              <Dialog.Content
                asChild
                forceMount
                onOpenAutoFocus={onOpenAutoFocus}
                onEscapeKeyDown={block}
                onPointerDownOutside={block}
                /* Without a description, tell Radix there is none (avoids its console warning). */
                {...(description ? {} : { 'aria-describedby': undefined })}
              >
                <motion.div
                  variants={modal}
                  initial="hidden"
                  animate="show"
                  exit="exit"
                  className={cn('relative flex max-h-full w-full flex-col overflow-hidden rounded-lg bg-surface shadow-lg outline-none', sizeClass[size], className)}
                >
                  {/* div, not <header>: a header here counts as a second page banner landmark. */}
                  <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
                    <div className="flex flex-col gap-1">
                      <Dialog.Title className="font-display text-display-sm font-medium text-fg">{title}</Dialog.Title>
                      {description && <Dialog.Description className="text-sm text-fg-secondary">{description}</Dialog.Description>}
                    </div>
                    {!hideClose && dismissible && (
                      <Dialog.Close asChild>
                        <IconButton label="Close" icon={<X />} size="sm" className="-mr-2 -mt-1" />
                      </Dialog.Close>
                    )}
                  </div>
                  {children && <div className="overflow-y-auto px-6 py-3 text-base text-fg-secondary">{children}</div>}
                  {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</footer>}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
