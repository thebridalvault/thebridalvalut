'use client';

import { useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Switch } from '@/components/ui/Switch';
import { ToastProvider } from '@/components/ui/Toast';
import { Brand } from '@/components/shells/Brand';
import { SkipLink } from '@/components/shells/SkipLink';
import { focusRing } from '@/components/ui/styles';
import { spring } from '@/lib/motion';
import { cn } from '@/lib/cn';
import { Buttons, MotionShowcase } from './Buttons';
import { Data } from './Data';
import { Display } from './Display';
import { Forms } from './Forms';
import { Foundations } from './Foundations';
import { Overlays } from './Overlays';

const TOC = [
  { id: 'foundations', label: 'Foundations' },
  { id: 'buttons', label: 'Buttons' },
  { id: 'forms', label: 'Forms' },
  { id: 'overlays', label: 'Overlays' },
  { id: 'display', label: 'Display' },
  { id: 'data', label: 'Data' },
  { id: 'motion', label: 'Motion' },
];

type Density = 'admin' | 'pos' | 'kiosk';
const densityAttrs: Record<Density, Record<string, string>> = {
  admin: { 'data-density': 'compact' },
  pos: { 'data-density': 'compact', 'data-surface': 'pos' },
  kiosk: { 'data-density': 'comfortable' },
};

export function DesignSystem() {
  const [reduced, setReduced] = useState(false);
  const [density, setDensity] = useState<Density>('admin');

  return (
    // A nested MotionConfig overrides the root MotionProvider, so the switch simulates the OS setting.
    <MotionConfig reducedMotion={reduced ? 'always' : 'user'} transition={spring.soft}>
      <ToastProvider>
        <SkipLink />
        <div className="min-h-dvh bg-surface-muted">
          <header className="sticky top-0 z-nav border-b border-line bg-surface">
            <div className="mx-auto flex max-w-content flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 lg:px-8">
              <div className="flex items-baseline gap-3">
                <Brand size="sm" />
                <span className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">Design system</span>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-x-8">
                <RadioGroup legend="Density" hideLegend orientation="horizontal" value={density} onValueChange={setDensity} options={[{ value: 'admin', label: 'Admin' }, { value: 'pos', label: 'POS' }, { value: 'kiosk', label: 'Kiosk' }]} />
                <Switch label="Simulate reduced motion" checked={reduced} onCheckedChange={setReduced} />
              </div>
            </div>
          </header>

          <div className="mx-auto grid max-w-content gap-10 px-4 py-10 lg:grid-cols-[12rem_minmax(0,1fr)] lg:px-8">
            <nav aria-label="Sections" className="lg:sticky lg:top-28 lg:self-start">
              <ul className="flex flex-wrap gap-1 lg:flex-col">
                {TOC.map((t) => (
                  <li key={t.id}>
                    <a href={`#${t.id}`} className={cn('flex min-h-target items-center rounded-md px-3 text-sm font-medium text-fg-secondary hover:bg-surface hover:text-fg', focusRing)}>
                      {t.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <main id="main" tabIndex={-1} className="flex min-w-0 flex-col gap-14 outline-none" {...densityAttrs[density]}>
              <div className="flex flex-col gap-3">
                <h1 className="font-display text-display-lg font-medium text-fg">Design system</h1>
                <p className="max-w-prose text-lg text-fg-secondary">
                  Every component in src/components/ui in each state it can be in. White, black and one confident cherry. Dev only: this route returns 404 in production unless NEXT_PUBLIC_ENABLE_DESIGN_SYSTEM is true.
                </p>
              </div>
              <Foundations />
              <Buttons />
              <Forms />
              <Overlays />
              <Display />
              <Data />
              <MotionShowcase />
            </main>
          </div>
        </div>
      </ToastProvider>
    </MotionConfig>
  );
}
