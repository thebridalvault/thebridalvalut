'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Extra content between the description and the actions (e.g. a summary of what will be lost). */
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** May return a promise; the confirm button shows loading until it settles. Closes on success, stays open on rejection. */
  onConfirm: () => void | Promise<void>;
  /**
   * Destructive actions use the black `dark` Button with a trash icon, never cherry
   * (cherry means "go" in this palette). Focus starts on Cancel.
   */
  destructive?: boolean;
  /** Force the loading state from outside. */
  loading?: boolean;
  /** Non-destructive confirm button variant. Default primary; use dark where cherry isn't the main action (e.g. sign out). */
  confirmVariant?: 'primary' | 'dark';
  /** Icon for a non-destructive confirm (destructive always shows the trash icon). */
  confirmIcon?: ReactNode;
  /** When set, the confirm button is disabled and says why (e.g. offline). */
  confirmDisabledReason?: string;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  destructive = false,
  loading,
  confirmVariant = 'primary',
  confirmIcon,
  confirmDisabledReason,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const isLoading = loading ?? busy;

  async function confirm() {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // Stay open so the person can retry; onConfirm is responsible for reporting the error.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !isLoading && onOpenChange(next)}
      title={title}
      description={description}
      size="sm"
      dismissible={!isLoading}
      onOpenAutoFocus={
        destructive
          ? (e) => {
              e.preventDefault();
              cancelRef.current?.focus();
            }
          : undefined
      }
      footer={
        <>
          <Button ref={cancelRef} variant="ghost" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'dark' : confirmVariant}
            leftIcon={destructive ? <Trash2 className="size-4" /> : confirmIcon}
            loading={isLoading}
            onClick={confirm}
            disabled={Boolean(confirmDisabledReason)}
            disabledReason={confirmDisabledReason}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
