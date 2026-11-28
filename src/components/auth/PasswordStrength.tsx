'use client';

import { motion } from 'framer-motion';
import { Circle, CircleCheck } from 'lucide-react';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { PASSWORD_RULES, STRENGTH_LABEL, passwordStrength } from '@/validators/password';

const fillClass = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;

/**
 * A compact hint under a new-password field: a thin strength bar and the rules on one line,
 * shown from the start (not only on failure).
 * The label is the signal; the bar colour only reinforces it.
 */
export function PasswordStrength({ password, id }: { password: string; id?: string }) {
  const score = passwordStrength(password);
  return (
    <div id={id} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
          <motion.div
            className={cn('h-full w-full origin-left rounded-full transition-colors duration-base', fillClass[score])}
            initial={false}
            animate={{ scaleX: password ? Math.max(score, 0.5) / 4 : 0 }}
            transition={spring.soft}
          />
        </div>
        <p className="w-20 text-right text-xs text-fg-subtle" aria-live="polite">
          <span className="sr-only">Password strength: </span>
          {password ? STRENGTH_LABEL[score] : ' '}
        </p>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs" aria-label="Password rules">
        {PASSWORD_RULES.map((rule) => {
          const met = password.length > 0 && rule.test(password);
          const Icon = met ? CircleCheck : Circle;
          return (
            <li key={rule.id} className={cn('flex items-center gap-1', met ? 'text-success-text' : 'text-fg-subtle')}>
              <Icon className="size-3 shrink-0" aria-hidden="true" />
              <span>
                {rule.hint}
                <span className="sr-only">{met ? ' (done)' : ' (not yet)'}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
