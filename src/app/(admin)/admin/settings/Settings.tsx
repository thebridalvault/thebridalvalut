'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { lazyComponent } from '@/components/lazy';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage, isApiError, type StoreSettings } from '@/services';
import type { SectionProps, SettingsPatch } from './shared';
import { SETTINGS_TABS, type SettingsTab } from './tabs';

/*
 * Each tab is its own chunk (D-94): the page loads only the tab it opens on, then fetches
 * the others while the browser is idle, so switching tabs stays instant.
 */
function TabSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading section" className="flex flex-col gap-5">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} shape="text" lines={2} />
      ))}
    </div>
  );
}

const StoreProfileTab = lazyComponent(() => import('./StoreProfileTab').then((m) => m.StoreProfileTab), TabSkeleton);
const RentalRulesTab = lazyComponent(() => import('./RentalRulesTab').then((m) => m.RentalRulesTab), TabSkeleton);
const TaxCurrencyTab = lazyComponent(() => import('./TaxCurrencyTab').then((m) => m.TaxCurrencyTab), TabSkeleton);
const InvoiceTab = lazyComponent(() => import('./InvoiceTab').then((m) => m.InvoiceTab), TabSkeleton);
const CategoriesTab = lazyComponent(() => import('./CategoriesTab').then((m) => m.CategoriesTab), TabSkeleton);
const KioskTab = lazyComponent(() => import('./KioskTab').then((m) => m.KioskTab), TabSkeleton);
const WhatsAppTab = lazyComponent(() => import('./WhatsAppTab').then((m) => m.WhatsAppTab), TabSkeleton);
const EmailTemplatesTab = lazyComponent(() => import('./EmailTemplatesTab').then((m) => m.EmailTemplatesTab), TabSkeleton);

const TAB_CODE: Record<SettingsTab, { preload: () => Promise<unknown> }> = {
  profile: StoreProfileTab,
  rental: RentalRulesTab,
  tax: TaxCurrencyTab,
  invoice: InvoiceTab,
  categories: CategoriesTab,
  kiosk: KioskTab,
  whatsapp: WhatsAppTab,
  emails: EmailTemplatesTab,
};

const labelOf = (t: SettingsTab) => SETTINGS_TABS.find((x) => x.value === t)!.label;

/** AD-08. One form per tab; each saves its own section with the document version (STALE_VERSION on conflict). */
export function Settings({ initialTab }: { initialTab: SettingsTab }) {
  const router = useRouter();
  const { toast } = useToast();
  const store = useStore();
  const online = useOnline();
  const { data, error, loading, reload } = useQuery('settings', () => api.settings.get());
  const [saved, setSaved] = useState<StoreSettings | null>(null);
  const settings = saved && (!data || saved.version >= data.version) ? saved : data;
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The opening tab's code starts downloading with the settings data; the rest once the page is idle.
  useEffect(() => {
    void TAB_CODE[initialTab].preload();
    const warm = () => Object.values(TAB_CODE).forEach((tab) => void tab.preload());
    // Safari has no requestIdleCallback; a short timeout does the same job there.
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(warm, 1500);
    return () => clearTimeout(id);
  }, [initialTab]);

  // Warn before closing or reloading the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const save = useCallback(
    async (patch: SettingsPatch, what: string) => {
      if (!settings) return false;
      setSaveError(null);
      try {
        const next = await api.settings.update({ version: settings.version, ...patch });
        setSaved(next);
        store.refresh();
        toast({ tone: 'success', title: `${what} saved` });
        return true;
      } catch (e) {
        if (isApiError(e, 'STALE_VERSION')) setConflict(true);
        else setSaveError(errorMessage(e));
        return false;
      }
    },
    [settings, store, toast]
  );

  function go(next: SettingsTab) {
    setTab(next);
    setSaveError(null);
    router.replace(`/admin/settings?tab=${next}`, { scroll: false });
  }

  function loadLatest() {
    setConflict(false);
    setSaved(null);
    setSaveError(null);
    reload();
  }

  let body: ReactNode;
  if (!settings && (loading || !error)) {
    body = (
      <div role="status" aria-busy="true" aria-label="Loading settings" className="flex flex-col gap-4">
        <Skeleton className="h-11 w-full max-w-2xl" />
        <Card padding="lg" className="flex flex-col gap-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} shape="text" lines={2} />
          ))}
        </Card>
      </div>
    );
  } else if (!settings) {
    body = <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load settings" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />;
  } else {
    // Keyed by version: after a save or a reload each form starts from the stored values.
    const props: SectionProps = { settings, save, onDirtyChange: setDirty, online };
    const content: Record<SettingsTab, ReactNode> = {
      profile: <StoreProfileTab key={`profile-${settings.version}`} {...props} />,
      rental: <RentalRulesTab key={`rental-${settings.version}`} {...props} />,
      tax: <TaxCurrencyTab key={`tax-${settings.version}`} {...props} />,
      invoice: <InvoiceTab key={`invoice-${settings.version}`} {...props} />,
      categories: <CategoriesTab online={online} />,
      kiosk: <KioskTab key={`kiosk-${settings.version}`} {...props} />,
      whatsapp: <WhatsAppTab key={`whatsapp-${settings.version}`} {...props} />,
      emails: <EmailTemplatesTab key={`emails-${settings.version}`} {...props} />,
    };
    body = (
      <Tabs<SettingsTab>
        label="Settings sections"
        value={tab}
        onValueChange={(next) => (next === tab ? undefined : dirty ? setPendingTab(next) : go(next))}
        items={SETTINGS_TABS.map((t) => ({
          value: t.value,
          label: t.label,
          content: (
            <Card padding="lg" className="mt-2 max-w-4xl">
              {saveError && t.value === tab && (
                <Alert tone="error" title="Not saved" className="mb-6">
                  {saveError}
                </Alert>
              )}
              {content[t.value]}
            </Card>
          ),
        }))}
      />
    );
  }

  return (
    <>
      <PageHeader title="Settings" description="Store details and the rules the POS follows. Only admins can change these." />
      {!online && (
        <Alert tone="warning" title="You’re offline" className="mb-4">
          You can look around, but changes can’t be saved until the connection is back.
        </Alert>
      )}
      {conflict && (
        <Alert
          tone="warning"
          title="Someone else changed the settings"
          className="mb-4"
          action={
            <Button variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" />} onClick={loadLatest}>
              Load the latest settings
            </Button>
          }
        >
          Another admin saved settings while you were editing, so your changes weren’t saved. Load the latest version, then make your changes again.
        </Alert>
      )}
      {body}

      <ConfirmDialog
        open={pendingTab !== null}
        onOpenChange={(open) => !open && setPendingTab(null)}
        title={`Discard your changes to ${labelOf(tab)}?`}
        description={`You haven’t saved them. If you open ${pendingTab ? labelOf(pendingTab) : 'another tab'}, they’re lost.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          if (pendingTab) go(pendingTab);
          setPendingTab(null);
        }}
      />
    </>
  );
}
