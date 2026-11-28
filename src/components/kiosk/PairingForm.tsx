'use client';

import { useState, type KeyboardEvent } from 'react';
import { motion, useAnimationControls } from 'framer-motion';
import { Check, Delete } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useCountdown, type Lock } from '@/hooks/useCountdown';
import { useOnline } from '@/hooks/useOnline';
import { cn } from '@/lib/cn';
import { PAIRING_CODE_LENGTH } from '@/lib/kiosk-constants';
import { shake } from '@/lib/motion';
import { api, errorMessage, isApiError } from '@/services';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * K-01 (gap G-06): the 8-digit code from Admin › Kiosk devices, on a large keypad (a hardware
 * keyboard works too). Success sets the httpOnly device cookie, then a full load opens the kiosk.
 */
export function PairingForm() {
  const online = useOnline();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [paired, setPaired] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const left = useCountdown(lock);
  const locked = left > 0;
  const slots = useAnimationControls();
  const full = code.length === PAIRING_CODE_LENGTH;

  const press = (digit: string) => {
    setError(null);
    setCode((c) => (c.length < PAIRING_CODE_LENGTH ? c + digit : c));
  };
  const back = () => setCode((c) => c.slice(0, -1));

  async function submit() {
    if (!full || busy || locked || paired) return;
    setBusy(true);
    try {
      const { device } = await api.devices.pair(code);
      setPaired(device.name);
      // A full load, so the proxy and the kiosk layout see the new cookie.
      window.location.assign(new URL('/kiosk', window.location.origin));
    } catch (e) {
      setCode('');
      void slots.start(shake);
      if (isApiError(e, 'RATE_LIMITED')) {
        setLock({ seconds: Number(e.details?.retryAfterSec ?? 900) });
        setError('Too many tries.');
      } else if (isApiError(e, 'PAIRING_CODE_INVALID')) setError('That code isn’t right or has expired. Check it, or ask an admin for a new one.');
      else if (isApiError(e, 'NETWORK')) setError('This tablet is offline. Connect it to the store Wi-Fi and try again.');
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') back();
    else if (e.key === 'Enter') void submit();
    else return;
    e.preventDefault();
  }

  const disabled = locked || busy || !online || paired !== null;
  const minutes = Math.ceil(left / 60);
  const message = paired
    ? `Paired as “${paired}”. Opening the kiosk…`
    : locked
      ? `Too many tries. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
      : !online
        ? 'This tablet is offline. Connect it to the store Wi-Fi to pair.'
        : error;

  return (
    // The keypad listens for typed digits too; tabIndex lets it take keyboard focus.
    <div onKeyDown={onKeyDown} tabIndex={-1} className="flex w-full max-w-md flex-col items-center gap-6 outline-none">
      <motion.div animate={slots} role="img" aria-label={`${code.length} of ${PAIRING_CODE_LENGTH} digits entered`} className="flex items-center gap-2">
        {Array.from({ length: PAIRING_CODE_LENGTH }, (_, i) => (
          <span
            key={i}
            className={cn(
              'flex h-16 w-11 items-center justify-center rounded-md border-2 text-3xl font-semibold lining-nums tabular-nums text-fg transition-colors duration-fast',
              i === 4 && 'ml-3',
              i < code.length ? 'border-ink' : i === code.length && !disabled ? 'border-primary' : 'border-line-strong'
            )}
          >
            {code[i] ?? ''}
          </span>
        ))}
      </motion.div>
      <p className={cn('min-h-7 text-center text-lg font-medium', paired ? 'text-success-text' : 'text-danger-text')} role="status" aria-live="polite">
        {message}
      </p>
      <div className="grid w-full max-w-xs grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <Button key={k} variant="outline" size="xl" lift={false} disabled={disabled || full} onClick={() => press(k)} className="text-2xl tabular">
            {k}
          </Button>
        ))}
        <Button variant="ghost" size="xl" lift={false} disabled={disabled || code.length === 0} onClick={back} aria-label="Delete last digit">
          <Delete className="size-6" aria-hidden="true" />
        </Button>
        <Button variant="outline" size="xl" lift={false} disabled={disabled || full} onClick={() => press('0')} className="text-2xl tabular">
          0
        </Button>
        <Button variant="dark" size="xl" lift={false} disabled={disabled || !full} loading={busy} onClick={() => void submit()} aria-label="Pair this kiosk">
          <Check className="size-6" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
