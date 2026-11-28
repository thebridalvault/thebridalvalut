'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CalendarRange, Download } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { BalancesPanel, ItemsPanel, OverduePanel, preloadPanels, StaffPanel } from '@/components/reports/LazyPanels';
import { RevenuePanel } from '@/components/reports/RevenuePanel';
import { autoGroup, reportQuery, useReportState, type ReportState } from '@/components/reports/state';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { useStoreToday } from '@/hooks/useStoreToday';
import { COMPARE_MODES, REPORT_PRESETS, type CompareMode, type ReportPreset } from '@/lib/reports';
import { api, errorMessage } from '@/services';
import type { ReportName } from '@/services/reports';

const TABS: { value: ReportName; label: string }[] = [
  { value: 'revenue', label: 'Revenue' },
  { value: 'items', label: 'Items' },
  { value: 'balances', label: 'Balances & deposits' },
  { value: 'overdue', label: 'Overdue & late fees' },
  { value: 'staff', label: 'Staff' },
];

/** Offers the browser a file to save, from text the service produced (no fetch here). */
function saveFile(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * AD-09 Reports (D-78, D-203, D-204): a period and a comparison for every tab, kept in the URL;
 * revenue by day, week or month; items with utilisation; balances and deposits; overdue and late
 * fees; staff. Each tab exports what it shows as CSV.
 */
export function Reports() {
  const [state, set] = useReportState();
  const { day } = useStore();
  const online = useOnline();
  const { toast } = useToast();
  const [picking, setPicking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const query = reportQuery(state);
  const group = state.group ?? autoGroup(state);
  useEffect(() => void preloadPanels(), []);
  const panels: Record<ReportName, ReactNode> = {
    revenue: <RevenuePanel query={query} group={group} onGroupChange={(g) => set({ group: g })} />,
    items: <ItemsPanel query={query} />,
    balances: <BalancesPanel />,
    overdue: <OverduePanel query={query} />,
    staff: <StaffPanel query={query} />,
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const r = await api.reports.csv(state.tab, { ...query, group });
      saveFile(r.filename, r.text);
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t export the CSV', description: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  }

  const rangeLabel = state.preset === 'custom' && state.from && state.to ? `${day(state.from)} – ${day(state.to, { day: 'numeric', month: 'short', year: 'numeric' })}` : null;
  const periodApplies = state.tab !== 'balances';

  return (
    <>
      <PageHeader
        title="Reports"
        description="Revenue is money taken for sales, rentals and fees, minus refunds. Deposits are held, not counted."
        actions={
          <Button variant="outline" size="sm" leftIcon={<Download className="size-4" />} loading={exporting} loadingText="Preparing" disabled={!online} disabledReason="You’re offline. Export needs the server." onClick={() => void exportCsv()}>
            Download CSV
          </Button>
        }
      />

      <div className="flex flex-col gap-section">
        <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Report period">
          <FormField label="Period" className="w-52">
            <Select
              value={state.preset}
              disabled={!periodApplies}
              onChange={(e) => {
                const v = e.target.value as ReportPreset | 'custom';
                if (v === 'custom') setPicking(true);
                else set({ preset: v, from: undefined, to: undefined, group: null });
              }}
              options={[...REPORT_PRESETS.map((p) => ({ value: p.value, label: p.label })), { value: 'custom', label: rangeLabel ?? 'Custom dates…' }]}
            />
          </FormField>
          <FormField label="Compare with" className="w-56">
            <Select value={state.compare} disabled={!periodApplies} onChange={(e) => set({ compare: e.target.value as CompareMode })} options={COMPARE_MODES.map((m) => ({ value: m.value, label: m.label }))} />
          </FormField>
          {state.preset === 'custom' && periodApplies && (
            <Button variant="ghost" size="md" leftIcon={<CalendarRange className="size-4" />} onClick={() => setPicking(true)}>
              Change dates
            </Button>
          )}
          {!periodApplies && <p className="pb-2.5 text-sm text-fg-secondary">Balances and deposits are as of today, whatever the period.</p>}
        </div>

        {/* Tabs renders only the active panel; the others' code is preloaded. */}
        <Tabs label="Reports" items={TABS.map((t) => ({ ...t, content: panels[t.value] }))} value={state.tab} onValueChange={(tab) => set({ tab })} />
      </div>

      {picking && <CustomRange state={state} onClose={() => setPicking(false)} onApply={(from, to) => set({ preset: 'custom', from, to, group: null })} />}
    </>
  );
}

function CustomRange({ state, onClose, onApply }: { state: ReportState; onClose: () => void; onApply: (from: string, to: string) => void }) {
  const { settings } = useStore();
  const today = useStoreToday(settings?.timezone);
  const [range, setRange] = useState<DateRange>({ start: state.from ?? null, end: state.to ?? null });
  const ready = Boolean(range.start && range.end);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title="Choose the report period"
      description="Pick the first and last day. Up to two years."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="dark"
            disabled={!ready}
            disabledReason="Pick a first and a last day."
            onClick={() => {
              onApply(range.start!, range.end!);
              onClose();
            }}
          >
            Show report
          </Button>
        </>
      }
    >
      {today ? <DateRangePicker label="Report period" value={range} onChange={setRange} today={today} minDate="2020-01-01" maxDate={today} months={2} neutral hideLegend locale={settings?.locale} /> : null}
    </Modal>
  );
}
