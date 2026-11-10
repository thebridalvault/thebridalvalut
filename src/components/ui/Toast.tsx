'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { toast as toastVariants } from '@/lib/motion';
import { IconButton } from './IconButton';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** ms before auto-dismiss. Errors default to staying until dismissed (WCAG 2.2.1). */
  duration?: number | null;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastApi {
  toast: (opts: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/* Semantic solids are under 3:1 on ink-raised, so each icon sits on its tint chip. */
const toneMeta: Record<ToastTone, { icon: typeof Info; className: string; label: string }> = {
  success: { icon: CheckCircle2, className: 'bg-success-subtle text-success', label: 'Success' },
  error: { icon: AlertCircle, className: 'bg-danger-subtle text-danger', label: 'Error' },
  warning: { icon: AlertTriangle, className: 'bg-warning-subtle text-warning', label: 'Warning' },
  info: { icon: Info, className: 'bg-info-subtle text-info', label: 'Note' },
};

const DEFAULT_DURATION = 5000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const toast = useCallback((opts: ToastOptions) => {
    const id = nextId.current++;
    setItems((all) => [...all.slice(-3), { ...opts, id }]);
    return id;
  }, []);
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* Persistent live regions: announced reliably, unlike regions inserted with content. */}
      <div aria-live="polite" aria-atomic="false" className="sr-only">
        {items.filter((t) => t.tone !== 'error').map((t) => (
          <p key={t.id}>{[toneMeta[t.tone ?? 'info'].label, t.title, t.description].filter(Boolean).join('. ')}</p>
        ))}
      </div>
      <div aria-live="assertive" aria-atomic="false" className="sr-only">
        {items.filter((t) => t.tone === 'error').map((t) => (
          <p key={t.id}>{['Error', t.title, t.description].filter(Boolean).join('. ')}</p>
        ))}
      </div>
      <section aria-label="Notifications" className="pointer-events-none fixed inset-x-0 top-0 z-toast flex justify-center p-4 sm:justify-end">
        <ol className="flex w-full max-w-sm flex-col gap-2">
          <AnimatePresence initial={false}>
            {items.map((t) => (
              <ToastCard key={t.id} item={t} dismiss={dismiss} />
            ))}
          </AnimatePresence>
        </ol>
      </section>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, dismiss }: { item: ToastItem; dismiss: (id: number) => void }) {
  const tone = item.tone ?? 'info';
  const meta = toneMeta[tone];
  const Icon = meta.icon;
  const duration = item.duration === undefined ? (tone === 'error' ? null : DEFAULT_DURATION) : item.duration;
  const [paused, setPaused] = useState(false);
  const onDismiss = () => dismiss(item.id);

  useEffect(() => {
    if (duration === null || paused) return;
    const t = window.setTimeout(() => dismiss(item.id), duration);
    return () => window.clearTimeout(t);
  }, [duration, paused, dismiss, item.id]);

  return (
    <motion.li
      layout
      variants={toastVariants}
      initial="hidden"
      animate="show"
      exit="exit"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="on-dark pointer-events-auto flex items-start gap-3 rounded-md bg-ink-raised p-4 text-white shadow-lg"
    >
      <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-full', meta.className)} aria-hidden="true">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-semibold text-white">{item.title}</p>
        {item.description && <p className="text-sm text-ink-muted">{item.description}</p>}
        {item.action && (
          <button
            type="button"
            onClick={() => {
              item.action?.onClick();
              onDismiss();
            }}
            className="mt-1 self-start rounded-sm text-sm font-semibold text-white underline underline-offset-4 outline-none hover:text-primary-on-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {item.action.label}
          </button>
        )}
      </div>
      <IconButton label="Dismiss notification" icon={<X />} size="sm" tone="dark" className="-mr-2 -mt-1" onClick={onDismiss} />
    </motion.li>
  );
}
