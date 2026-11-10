'use client';

import { motion } from 'framer-motion';
import { Circle, CircleCheck } from 'lucide-react';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { PASSWORD_RULES, STRENGTH_LABEL, passwordStrength } from '@/validators/password';

const fillClass = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;

/**
 * Strength meter plus the rules, shown from the start (not only on failure).
 * The label is the signal; the bar colour only reinforces it.
 */
export function PasswordStrength({ password, id }: { password: string; id?: string }) {
  const score = passwordStrength(password);
  return (
    <div id={id} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
          <motion.div
            className={cn('h-full w-full origin-left rounded-full transition-colors duration-base', fillClass[score])}
            initial={false}
            animate={{ scaleX: password ? Math.max(score, 0.5) / 4 : 0 }}
            transition={spring.soft}
          />
        </div>
        <p className="w-24 text-right text-sm font-medium text-fg-secondary" aria-live="polite">
          <span className="sr-only">Password strength: </span>
          {password ? STRENGTH_LABEL[score] : ' '}
        </p>
      </div>
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2" aria-label="Password rules">
        {PASSWORD_RULES.map((rule) => {
          const met = password.length > 0 && rule.test(password);
          const Icon = met ? CircleCheck : Circle;
          return (
            <li key={rule.id} className={cn('flex items-start gap-2', met ? 'text-success-text' : 'text-fg-subtle')}>
              <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {rule.label}
                <span className="sr-only">{met ? ' (done)' : ' (not yet)'}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
