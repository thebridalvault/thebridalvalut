'use client';

import { useEffect, type ReactNode } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { StoreSettings, StoreSettingsUpdateInput } from '@/validators/settings';

export type SettingsPatch = Omit<StoreSettingsUpdateInput, 'version'>;

export interface SectionProps {
  settings: StoreSettings;
  /** PATCHes the section with the current version. Resolves true when saved. */
  save: (patch: SettingsPatch, what: string) => Promise<boolean>;
  onDirtyChange: (dirty: boolean) => void;
  online: boolean;
}

/** Tells the page whether this tab has unsaved edits (tab switch and unload guards). */
export function useReportDirty(dirty: boolean, onDirtyChange: (dirty: boolean) => void) {
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
}

/** A titled group of fields inside a settings tab. */
export function FieldGroup({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-fg">{title}</h2>
        {description && <p className="text-sm text-fg-secondary">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Save row at the foot of a settings form. */
export function SaveBar({ dirty, saving, online, saveLabel, onDiscard }: { dirty: boolean; saving: boolean; online: boolean; saveLabel: string; onDiscard: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
      <p className="mr-auto text-sm text-fg-subtle" aria-live="polite">
        {dirty ? 'You have unsaved changes.' : 'All changes saved.'}
      </p>
      {dirty && (
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          Discard changes
        </Button>
      )}
      <Button
        type="submit"
        leftIcon={<Save className="size-4" />}
        loading={saving}
        loadingText="Saving"
        disabled={!dirty || !online}
        disabledReason={!online ? 'You’re offline. Changes can’t be saved until the connection is back.' : 'Nothing to save yet.'}
      >
        {saveLabel}
      </Button>
    </div>
  );
}
