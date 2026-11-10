'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/motion';
import { Group, Section } from './parts';

interface Swatch {
  name: string;
  cssVar: string;
  cls: string;
  /** Text class to render the sample "Aa" in, when the token is a background. */
  on?: string;
}

/* Every class is written out in full so Tailwind can see it. */
const COLOURS: { group: string; swatches: Swatch[] }[] = [
  { group: 'Surfaces', swatches: [
    { name: 'bg', cssVar: '--bg', cls: 'bg-bg', on: 'text-fg' },
    { name: 'surface', cssVar: '--surface', cls: 'bg-surface', on: 'text-fg' },
    { name: 'surface-muted', cssVar: '--surface-muted', cls: 'bg-surface-muted', on: 'text-fg' },
    { name: 'surface-sunken', cssVar: '--surface-sunken', cls: 'bg-surface-sunken', on: 'text-fg' },
    { name: 'surface-disabled', cssVar: '--surface-disabled', cls: 'bg-surface-disabled', on: 'text-fg-secondary' },
  ] },
  { group: 'Text and lines', swatches: [
    { name: 'fg', cssVar: '--text', cls: 'bg-fg', on: 'text-white' },
    { name: 'fg-secondary', cssVar: '--text-secondary', cls: 'bg-fg-secondary', on: 'text-white' },
    { name: 'fg-subtle', cssVar: '--text-subtle', cls: 'bg-fg-subtle', on: 'text-white' },
    { name: 'fg-placeholder', cssVar: '--text-placeholder', cls: 'bg-fg-placeholder', on: 'text-white' },
    { name: 'line', cssVar: '--border', cls: 'bg-line', on: 'text-fg' },
    { name: 'line-strong', cssVar: '--border-strong', cls: 'bg-line-strong', on: 'text-fg' },
  ] },
  { group: 'Wild cherry', swatches: [
    { name: 'primary', cssVar: '--cherry', cls: 'bg-primary', on: 'text-white' },
    { name: 'primary-hover', cssVar: '--cherry-hover', cls: 'bg-primary-hover', on: 'text-white' },
    { name: 'primary-active', cssVar: '--cherry-active', cls: 'bg-primary-active', on: 'text-white' },
    { name: 'primary-subtle', cssVar: '--cherry-subtle', cls: 'bg-primary-subtle', on: 'text-primary-text' },
    { name: 'primary-subtle-hover', cssVar: '--cherry-subtle-hover', cls: 'bg-primary-subtle-hover', on: 'text-primary-text' },
    { name: 'primary-on-dark', cssVar: '--cherry-on-dark', cls: 'bg-primary-on-dark', on: 'text-fg' },
  ] },
  { group: 'Ink', swatches: [
    { name: 'ink', cssVar: '--ink', cls: 'bg-ink', on: 'text-white' },
    { name: 'ink-hover', cssVar: '--ink-hover', cls: 'bg-ink-hover', on: 'text-white' },
    { name: 'ink-raised', cssVar: '--ink-raised', cls: 'bg-ink-raised', on: 'text-ink-muted' },
  ] },
  { group: 'Semantic', swatches: [
    { name: 'success-subtle', cssVar: '--success-subtle', cls: 'bg-success-subtle', on: 'text-success-text' },
    { name: 'warning-subtle', cssVar: '--warning-subtle', cls: 'bg-warning-subtle', on: 'text-warning-text' },
    { name: 'danger-subtle', cssVar: '--danger-subtle', cls: 'bg-danger-subtle', on: 'text-danger-text' },
    { name: 'info-subtle', cssVar: '--info-subtle', cls: 'bg-info-subtle', on: 'text-info-text' },
  ] },
  { group: 'Calendar', swatches: [
    { name: 'cal-available', cssVar: '--cal-available-bg', cls: 'bg-cal-available-bg', on: 'text-cal-available-fg' },
    { name: 'cal-booked', cssVar: '--cal-booked-bg', cls: 'bg-cal-booked-bg line-through', on: 'text-cal-booked-fg' },
    { name: 'cal-cleaning', cssVar: '--cal-cleaning-bg', cls: 'pattern-cleaning bg-cal-cleaning-bg', on: 'text-cal-cleaning-fg' },
    { name: 'cal-selected', cssVar: '--cal-selected-bg', cls: 'bg-cal-selected-bg', on: 'text-cal-selected-fg' },
  ] },
];

const noSubscribe = () => () => {};

/** Reads the live value of a CSS custom property (empty during SSR). */
function TokenValue({ cssVar }: { cssVar: string }) {
  const value = useSyncExternalStore(
    noSubscribe,
    () => getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim(),
    () => ''
  );
  return <>{value || cssVar}</>;
}

const DISPLAY = [
  { cls: 'text-display-xl', label: 'display-xl · kiosk hero' },
  { cls: 'text-display-lg', label: 'display-lg · auth, kiosk' },
  { cls: 'text-display-md', label: 'display-md · page titles' },
  { cls: 'text-display-sm', label: 'display-sm · dialogs, cards' },
];
const UI = [
  { cls: 'text-2xl', label: '2xl' },
  { cls: 'text-xl', label: 'xl' },
  { cls: 'text-lg', label: 'lg · kiosk body' },
  { cls: 'text-base', label: 'base · body, controls' },
  { cls: 'text-sm', label: 'sm · admin tables, help text' },
  { cls: 'text-xs', label: 'xs · table headers, eyebrows' },
];

export function Foundations() {
  return (
    <Section id="foundations" title="Foundations" intro="Colour values are FINAL and come from src/styles/tokens.css. Everything else lives in src/styles/foundation.css. Components only use the semantic Tailwind names shown here.">
      <Group title="Colour">
        <div className="flex flex-col gap-6">
          {COLOURS.map((g) => (
            <div key={g.group} className="flex flex-col gap-2">
              <p className="text-sm font-medium text-fg-secondary">{g.group}</p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {g.swatches.map((s) => (
                  <li key={s.name} className="flex flex-col overflow-hidden rounded-md border border-line bg-surface">
                    <span className={cn('flex h-16 items-end p-2 font-display text-xl', s.cls, s.on)} aria-hidden="true">
                      Aa
                    </span>
                    <span className="flex flex-col px-2 py-1.5">
                      <span className="text-xs font-semibold text-fg">{s.name}</span>
                      <span className="text-xs text-fg-subtle tabular"><TokenValue cssVar={s.cssVar} /></span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Group>

      <Group title="Type" note="Cormorant Garamond for display (serif), Inter for UI. Money and figures use tabular numbers.">
        <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5">
          {DISPLAY.map((t) => (
            <div key={t.cls} className="flex flex-col gap-1 border-b border-line pb-4 last:border-0 last:pb-0">
              <p className={cn('font-display font-medium text-fg', t.cls)}>
                The ivory lace <span className="italic">mermaid</span>
              </p>
              <p className="text-xs text-fg-subtle">{t.label}</p>
            </div>
          ))}
          {UI.map((t) => (
            <div key={t.cls} className="flex items-baseline justify-between gap-4">
              <p className={cn('text-fg', t.cls)}>Reserved for 14 November, return by the 18th</p>
              <p className="shrink-0 text-xs text-fg-subtle">{t.label}</p>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-6 border-t border-line pt-4 text-base">
            <div>
              <p className="text-xs text-fg-subtle">Proportional</p>
              <p className="[font-variant-numeric:proportional-nums]">1,111.11<br />8,808.80</p>
            </div>
            <div>
              <p className="text-xs text-fg-subtle">Tabular (.tabular)</p>
              <p className="tabular">1,111.11<br />8,808.80</p>
            </div>
          </div>
        </div>
      </Group>

      <div className="grid gap-8 md:grid-cols-2">
        <Group title="Radius">
          <div className="flex flex-wrap gap-4 rounded-lg border border-line bg-surface p-5">
            {(['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-full'] as const).map((r) => (
              <div key={r} className="flex flex-col items-center gap-2">
                <span className={cn('size-14 border border-line-strong bg-surface-muted', r)} aria-hidden="true" />
                <span className="text-xs text-fg-subtle">{r.replace('rounded-', '')}</span>
              </div>
            ))}
          </div>
        </Group>
        <Group title="Elevation">
          <div className="flex flex-wrap gap-6 rounded-lg border border-line bg-surface-muted p-5">
            {(['shadow-sm', 'shadow-md', 'shadow-lg'] as const).map((s) => (
              <div key={s} className={cn('flex size-20 items-end rounded-md bg-surface p-2 text-xs text-fg-subtle', s)}>
                {s.replace('shadow-', '')}
              </div>
            ))}
          </div>
        </Group>
        <Group title="Density" note="Set by data-density / data-surface on a shell. Use the toggle at the top of this page to preview.">
          <div className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface p-5">
            {(
              [
                ['h-control', 'control'],
                ['h-target', 'target min'],
                ['h-row', 'table row'],
              ] as const
            ).map(([cls, label]) => (
              <div key={cls} className="flex flex-col items-center gap-2">
                <span className={cn('w-16 rounded-sm bg-primary-subtle ring-1 ring-primary', cls)} aria-hidden="true" />
                <span className="text-xs text-fg-subtle">{label}</span>
              </div>
            ))}
          </div>
        </Group>
        <Group title="Motion tokens" note="Framer Motion presets in src/lib/motion.ts. CSS-side durations in tokens.css for colour transitions.">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border border-line bg-surface p-5 text-sm tabular">
            {Object.entries(duration).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-fg-secondary">duration.{k}</dt>
                <dd className="text-fg">{v * 1000} ms</dd>
              </div>
            ))}
          </dl>
        </Group>
      </div>
    </Section>
  );
}
