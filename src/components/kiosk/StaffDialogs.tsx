'use client';

import { useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { motion, useAnimationControls } from 'framer-motion';
import { Check, Delete, LayoutDashboard, RotateCcw, ScanBarcode, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useCountdown, type Lock } from '@/hooks/useCountdown';
import { useOnline } from '@/hooks/useOnline';
import { cn } from '@/lib/cn';
import { shake } from '@/lib/motion';
import { api, errorMessage, isApiError } from '@/services';
import type { StaffStage } from './StaffExit';

const PIN_MAX = 8;
const PIN_MIN = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

function PinPad({ open, onClose, onVerified }: { open: boolean; onClose: () => void; onVerified: () => void }) {
  const online = useOnline();
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const left = useCountdown(lock);
  const locked = left > 0;
  const dots = useAnimationControls();

  const press = (digit: string) => {
    setError(null);
    setPin((p) => (p.length < PIN_MAX ? p + digit : p));
  };
  const back = () => setPin((p) => p.slice(0, -1));

  async function submit() {
    if (pin.length < PIN_MIN || checking || locked) return;
    setChecking(true);
    try {
      await api.kiosk.verifyExitPin(pin);
      setPin('');
      onVerified();
    } catch (e) {
      setPin('');
      void dots.start(shake);
      if (isApiError(e, 'RATE_LIMITED')) {
        setLock({ seconds: Number(e.details?.retryAfterSec ?? 60) });
        setError('Too many wrong tries. Wait, then try again.');
      } else if (isApiError(e, 'INVALID_PIN')) {
        const n = Number(e.details?.attemptsLeft);
        setError(Number.isFinite(n) ? `That PIN isn’t right. ${n} ${n === 1 ? 'try' : 'tries'} left.` : 'That PIN isn’t right.');
      } else if (isApiError(e, 'NETWORK')) {
        setError('The PIN can’t be checked without a connection. Try again when the kiosk is back online.');
      } else setError(errorMessage(e));
    } finally {
      setChecking(false);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') back();
    else if (e.key === 'Enter') void submit();
    else return;
    e.preventDefault();
  }

  const disabled = locked || checking || !online;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        setPin('');
        setError(null);
        onClose();
      }}
      size="sm"
      title="Staff only"
      description="Enter the kiosk PIN to leave kiosk mode."
    >
      <div onKeyDown={onKeyDown} className="flex flex-col items-center gap-6 pb-4">
        <motion.div animate={dots} role="img" aria-label={`${pin.length} of at least ${PIN_MIN} digits entered`} className="flex h-6 items-center gap-3">
          {Array.from({ length: Math.max(PIN_MIN, pin.length) }, (_, i) => (
            <span key={i} className={cn('size-4 rounded-full border-2 border-ink transition-colors duration-fast', i < pin.length ? 'bg-ink' : 'bg-transparent')} />
          ))}
        </motion.div>
        <p className="min-h-6 text-center text-base font-medium text-danger-text" role="alert">
          {locked ? `Too many wrong tries. Try again in ${left} seconds.` : !online ? 'You’re offline. The PIN can’t be checked until the connection is back.' : error}
        </p>
        <div className="grid w-full max-w-xs grid-cols-3 gap-3">
          {KEYS.map((k) => (
            <Button key={k} variant="outline" size="xl" lift={false} disabled={disabled} onClick={() => press(k)} className="text-2xl tabular">
              {k}
            </Button>
          ))}
          <Button variant="ghost" size="xl" lift={false} disabled={disabled || pin.length === 0} onClick={back} aria-label="Delete last digit">
            <Delete className="size-6" aria-hidden="true" />
          </Button>
          <Button variant="outline" size="xl" lift={false} disabled={disabled} onClick={() => press('0')} className="text-2xl tabular">
            0
          </Button>
          <Button variant="dark" size="xl" lift={false} disabled={disabled || pin.length < PIN_MIN} loading={checking} onClick={() => void submit()} aria-label="Check PIN">
            <Check className="size-6" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function StaffMenu({ open, onClose, onLeave }: { open: boolean; onClose: () => void; onLeave: () => void }) {
  const router = useRouter();
  const leave = (href: string) => {
    onLeave();
    onClose();
    router.push(href);
  };
  return (
    <Modal open={open} onOpenChange={(next) => !next && onClose()} size="sm" title="Staff options" description="Leaving clears the customer’s wishlist on this kiosk.">
      <div className="flex flex-col gap-3 pb-4">
        <Button variant="dark" size="xl" fullWidth leftIcon={<ScanBarcode className="size-5" />} onClick={() => leave('/pos')}>
          Open the POS
        </Button>
        <Button variant="outline" size="xl" fullWidth leftIcon={<LayoutDashboard className="size-5" />} onClick={() => leave('/admin')}>
          Open Admin
        </Button>
        <Button
          variant="outline"
          size="xl"
          fullWidth
          leftIcon={<RotateCcw className="size-5" />}
          onClick={() => {
            onLeave();
            // A full load (not a client navigation) picks up new settings and app code.
            window.location.assign(new URL('/kiosk', window.location.origin));
          }}
        >
          Restart the kiosk
        </Button>
        <Button variant="ghost" size="xl" fullWidth leftIcon={<X className="size-5" />} onClick={onClose}>
          Back to the kiosk
        </Button>
      </div>
    </Modal>
  );
}

export function StaffDialogs({ stage, onStageChange, onLeave }: { stage: StaffStage; onStageChange: (s: StaffStage) => void; onLeave: () => void }) {
  return (
    <>
      <PinPad open={stage === 'pin'} onClose={() => onStageChange('closed')} onVerified={() => onStageChange('menu')} />
      <StaffMenu open={stage === 'menu'} onClose={() => onStageChange('closed')} onLeave={onLeave} />
    </>
  );
}
