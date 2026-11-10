'use client';

import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { drawerLeft, drawerRight } from '@/lib/motion';
import { IconButton } from './IconButton';
import { Scrim } from './Modal';

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  side?: 'right' | 'left';
  /** Visually hide the title (it is still announced). Useful for nav drawers. */
  hideTitle?: boolean;
  className?: string;
}

export function Drawer({ open, onOpenChange, title, description, children, footer, side = 'right', hideTitle, className }: DrawerProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Scrim />
            <Dialog.Content asChild forceMount {...(description ? {} : { 'aria-describedby': undefined })}>
              <motion.div
                variants={side === 'right' ? drawerRight : drawerLeft}
                initial="hidden"
                animate="show"
                exit="exit"
                className={cn(
                  'fixed inset-y-0 z-modal flex w-full max-w-drawer flex-col bg-surface shadow-lg outline-none',
                  side === 'right' ? 'right-0' : 'left-0',
                  className
                )}
              >
                <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
                  <div className={cn('flex flex-col gap-1', hideTitle && 'sr-only')}>
                    <Dialog.Title className="font-display text-display-sm font-medium text-fg">{title}</Dialog.Title>
                    {description && <Dialog.Description className="text-sm text-fg-secondary">{description}</Dialog.Description>}
                  </div>
                  <Dialog.Close asChild>
                    <IconButton label="Close" icon={<X />} size="sm" className={cn(hideTitle && 'ml-auto')} />
                  </Dialog.Close>
                </div>
                <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
                {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">{footer}</footer>}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
