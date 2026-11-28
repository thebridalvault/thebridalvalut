'use client';

import { useMemo } from 'react';
import { Button } from '@/components/ui/Button';
import { Combobox, type ComboboxOption } from '@/components/ui/Combobox';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage } from '@/services';
import { usePosCart } from '@/stores/usePosCart';
import { usePos } from './PosContext';

/* Under users: so the admin team screen's invalidate('users:') refreshes it, not after every sale. */
export const STAFF_DIRECTORY_KEY = 'users:directory';

const backToScan = () => document.querySelector<HTMLElement>('[data-scan-input]')?.focus();

/**
 * "Closed by" on the checkout (D-207): who closed this customer, for staff sales. Optional, so it
 * never blocks checkout; cleared after each sale, kept on a held cart. Picking returns to the scan field.
 */
export function SalesStaffField() {
  const { staffId } = usePos();
  const online = useOnline();
  const salesStaff = usePosCart((s) => s.salesStaff);
  const setSalesStaff = usePosCart((s) => s.setSalesStaff);
  const { data, error, loading, reload } = useQuery(STAFF_DIRECTORY_KEY, () => api.users.directory());

  const options = useMemo<ComboboxOption[]>(() => {
    const team = data?.users ?? [];
    const you = team.filter((u) => u.id === staffId);
    const list = [...you, ...team.filter((u) => u.id !== staffId)].map((u) => ({
      value: u.id,
      label: u.id === staffId ? `${u.name} (you)` : u.name,
      description: u.role === 'admin' ? 'Admin' : 'Staff',
    }));
    // A held pick stays visible even before the list loads (or if they've left since).
    if (salesStaff && !list.some((o) => o.value === salesStaff.id)) list.unshift({ value: salesStaff.id, label: salesStaff.name, description: 'Not on the team list' });
    return list;
  }, [data, staffId, salesStaff]);

  function choose(id: string | null) {
    if (!id) return setSalesStaff(null);
    const u = data?.users.find((x) => x.id === id);
    if (!u) return;
    setSalesStaff({ id: u.id, name: u.name });
    backToScan();
  }

  const unavailable = !data && (!online || error);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="pos-sales-staff" className="text-sm font-medium text-fg">
          Closed by <span className="font-normal text-fg-subtle">(optional)</span>
        </label>
        {salesStaff && (
          <Button size="sm" variant="ghost" lift={false} onClick={() => { setSalesStaff(null); backToScan(); }} aria-label={`Clear closed by ${salesStaff.name}`}>
            Clear
          </Button>
        )}
      </div>
      <Combobox
        id="pos-sales-staff"
        value={salesStaff?.id ?? null}
        onValueChange={choose}
        options={options}
        placeholder={unavailable ? 'Team list unavailable' : 'Search the team…'}
        loading={loading && !data}
        disabled={Boolean(unavailable) && !salesStaff}
        emptyText={data ? 'No one on the team matches.' : 'Loading the team…'}
      />
      {unavailable ? (
        <p className="text-xs text-fg-secondary">
          {!online ? 'Offline: the team list loads when you’re back online.' : `Couldn’t load the team. ${errorMessage(error)}`}{' '}
          {online && (
            <button type="button" onClick={reload} className="underline decoration-line-strong underline-offset-2 hover:text-fg">
              Try again
            </button>
          )}
        </p>
      ) : (
        <p className="text-xs text-fg-subtle">For staff sales. Leave empty if no one in particular closed it.</p>
      )}
    </div>
  );
}
