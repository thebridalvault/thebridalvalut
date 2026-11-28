'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Eye, FileText, Lock, Pencil, Ruler, Trash2, Upload } from 'lucide-react';
import { useSession } from '@/components/auth/SessionProvider';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DayPicker } from '@/components/ui/DayPicker';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { ID_PROOF_KINDS, ID_PROOF_LABEL, ID_PROOF_MAX_BYTES, ID_PROOF_TYPES, MEASUREMENT_FIELDS, type IdProofKind, type MeasurementKey } from '@/lib/customer-constants';
import { addDays, type IsoDay } from '@/lib/day';
import { api, errorMessage, isApiError, type CustomerContact, type CustomerProfile, type IdProofDTO } from '@/services';
import { fieldErrors } from '@/services/errors';
import { afterCustomerChange } from './shared';
import { usePaths } from '@/components/shells/paths';

const OFFLINE = 'You’re offline. This needs a connection.';

function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-fg">{children}</h2>
      {action}
    </div>
  );
}

/* ---------- contact details ---------- */

export function ContactCard({ profile }: { profile: CustomerProfile }) {
  const paths = usePaths();
  const c = profile.customer;
  const online = useOnline();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: c.name, phone: c.phone ?? '', email: c.email ?? '' });
  const [errors, setErrors] = useState<Partial<Record<'name' | 'phone' | 'email', ReactNode>>>({});
  const [saving, setSaving] = useState(false);
  // Live profiles mask phone and email (D-293): the full values come from an audited call, on request.
  const [full, setFull] = useState<CustomerContact | null>(null);
  const [revealing, setRevealing] = useState<'show' | 'edit' | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const shown: CustomerContact | null = full ?? (c.contactMasked ? null : { phone: c.phone, email: c.email });

  async function reveal(why: 'show' | 'edit'): Promise<CustomerContact | null> {
    if (shown) return shown;
    setRevealing(why);
    setRevealError(null);
    try {
      const r = await api.customers.contact(c.id);
      setFull(r);
      return r;
    } catch (e) {
      setRevealError(errorMessage(e));
      return null;
    } finally {
      setRevealing(null);
    }
  }

  async function startEditing() {
    const v = await reveal('edit');
    if (!v) return;
    setForm({ name: c.name, phone: v.phone ?? '', email: v.email ?? '' });
    setErrors({});
    setEditing(true);
  }

  async function save() {
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'Enter the customer’s name.';
    const digits = form.phone.replace(/\D/g, '');
    if (!/^\+?[\d\s()-]+$/.test(form.phone.trim()) || digits.length < 7 || digits.length > 15) next.phone = 'Enter a phone number with 7 to 15 digits.';
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Enter an email like name@example.com, or leave it empty.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const p = await api.customers.update(c.id, { name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim() });
      afterCustomerChange(p);
      setEditing(false);
      toast({ tone: 'success', title: 'Contact details saved' });
    } catch (e) {
      if (isApiError(e, 'DUPLICATE_PHONE')) {
        const other = e.details as { customerId: string; name: string };
        setErrors({ phone: <>This number belongs to <Link href={paths.customer(other.customerId)} className="underline underline-offset-4">{other.name}</Link>.</> });
      } else {
        const fields = fieldErrors(e);
        setErrors(Object.keys(fields).length ? { name: fields.name, phone: fields.phone, email: fields.email } : { name: errorMessage(e) });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="md">
      <CardTitle
        action={
          !editing && (
            <span className="flex gap-1">
              {!shown && (
                <Button variant="ghost" size="sm" leftIcon={<Eye className="size-4" />} loading={revealing === 'show'} onClick={() => void reveal('show')} disabled={!online || revealing !== null} disabledReason={OFFLINE}>
                  Show
                </Button>
              )}
              <Button variant="ghost" size="sm" leftIcon={<Pencil className="size-4" />} loading={revealing === 'edit'} onClick={() => void startEditing()} disabled={!online || revealing !== null} disabledReason={OFFLINE}>
                Edit
              </Button>
            </span>
          )
        }
      >
        Contact details
      </CardTitle>
      {editing ? (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FormField label="Name" required error={typeof errors.name === 'string' ? errors.name : undefined}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} autoComplete="off" />
          </FormField>
          <FormField label="Phone" required error={typeof errors.phone === 'string' ? errors.phone : undefined}>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" autoComplete="off" />
          </FormField>
          {errors.phone && typeof errors.phone !== 'string' && <p className="-mt-2 text-sm font-medium text-danger-text" role="alert">{errors.phone}</p>}
          <FormField label="Email" error={typeof errors.email === 'string' ? errors.email : undefined}>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={120} autoComplete="off" />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" size="sm" loading={saving}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <dl className="flex flex-col gap-2">
            <div>
              <dt className="text-fg-secondary">Phone</dt>
              <dd className="tabular text-fg">{shown ? (shown.phone ? <a href={`tel:${shown.phone.replace(/\s/g, '')}`} className="underline-offset-4 hover:underline">{shown.phone}</a> : '—') : (c.phone ?? '—')}</dd>
            </div>
            <div>
              <dt className="text-fg-secondary">Email</dt>
              <dd className="break-all text-fg">{shown ? (shown.email ? <a href={`mailto:${shown.email}`} className="underline-offset-4 hover:underline">{shown.email}</a> : '—') : (c.email ?? '—')}</dd>
            </div>
          </dl>
          {/* Notes sit beside the list: a <dl> may only hold dt/dd groups (axe definition-list). */}
          {!shown && <p className="flex items-center gap-1.5 text-xs text-fg-subtle"><Lock className="size-3.5" aria-hidden="true" /> Partly hidden. Showing them in full is recorded.</p>}
          {revealError && <p className="text-sm font-medium text-danger-text" role="alert">{revealError}</p>}
        </div>
      )}
    </Card>
  );
}

/* ---------- measurements (D-152) ---------- */

type Draft = Record<MeasurementKey, string>;
const empty: Draft = { bust: '', waist: '', hips: '', height: '' };

export function MeasurementsCard({ profile, today }: { profile: CustomerProfile; today: IsoDay }) {
  const c = profile.customer;
  const online = useOnline();
  const { day, instant, settings } = useStore();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(empty);
  const [measuredOn, setMeasuredOn] = useState<IsoDay>(today);
  const [errors, setErrors] = useState<Partial<Record<MeasurementKey | 'form', string>>>({});
  const [saving, setSaving] = useState(false);

  function start() {
    setDraft(Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f.key, c.measurements?.[f.key]?.toString() ?? ''])) as Draft);
    setMeasuredOn(today);
    setErrors({});
    setOpen(true);
  }

  async function save() {
    const next: typeof errors = {};
    const values: Partial<Record<MeasurementKey, number>> = {};
    for (const f of MEASUREMENT_FIELDS) {
      const raw = draft[f.key].trim().replace(',', '.');
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 10 || n > 250) next[f.key] = 'Use 10 to 250 cm.';
      else if (!Number.isInteger(n * 2)) next[f.key] = 'Round to the nearest half centimetre.';
      else values[f.key] = n;
    }
    if (!Object.keys(values).length && !Object.keys(next).length) next.form = 'Enter at least one measurement.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const p = await api.customers.update(c.id, { measurements: { ...values, measuredOn } });
      afterCustomerChange(p);
      setOpen(false);
      toast({ tone: 'success', title: 'Measurements saved', description: `Measured on ${day(measuredOn, { day: 'numeric', month: 'long', year: 'numeric' })}.` });
    } catch (e) {
      setErrors({ form: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  const fmt = (v?: number) => (v === undefined ? '—' : `${v} cm`);
  return (
    <Card padding="md">
      <CardTitle action={<Button variant="ghost" size="sm" leftIcon={<Ruler className="size-4" />} onClick={start} disabled={!online} disabledReason={OFFLINE}>New measurements</Button>}>
        Measurements
      </CardTitle>
      {c.measurements ? (
        <>
          <p className="mb-2 text-xs text-fg-subtle">Measured on {c.measuredOn ? day(c.measuredOn, { day: 'numeric', month: 'long', year: 'numeric' }) : 'an unknown day'}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {MEASUREMENT_FIELDS.map((f) => (
              <div key={f.key} className="flex justify-between gap-2">
                <dt className="text-fg-secondary">{f.label}</dt>
                <dd className="tabular text-fg">{fmt(c.measurements?.[f.key])}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-sm text-fg-subtle">No measurements yet.</p>
      )}
      {profile.measurementHistory.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-fg-secondary underline underline-offset-4">History ({profile.measurementHistory.length})</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs tabular">
              <caption className="sr-only">Earlier measurements, newest first</caption>
              <thead>
                <tr className="text-left text-fg-secondary">
                  <th scope="col" className="py-1 pr-2 font-medium">Measured on</th>
                  {MEASUREMENT_FIELDS.map((f) => (
                    <th key={f.key} scope="col" className="py-1 pr-2 font-medium">
                      {f.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {profile.measurementHistory.map((m, i) => (
                  <tr key={i} className="border-t border-line" title={`Recorded by ${m.recordedBy.name}, ${instant(m.recordedAt)}`}>
                    <th scope="row" className="py-1 pr-2 text-left font-normal">
                      {day(m.measuredOn, { day: 'numeric', month: 'short', year: 'numeric' })}
                    </th>
                    {MEASUREMENT_FIELDS.map((f) => (
                      <td key={f.key} className="py-1 pr-2">
                        {m.values[f.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <Modal
        open={open}
        onOpenChange={(o) => !saving && setOpen(o)}
        title="New measurements"
        description="Saved as a new entry. The current set moves to the history."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="dark" loading={saving} onClick={() => void save()}>
              Save measurements
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 text-fg">
          <div className="grid grid-cols-2 gap-3">
            {MEASUREMENT_FIELDS.map((f) => (
              <FormField key={f.key} label={`${f.label} (cm)`} error={errors[f.key]}>
                <Input inputMode="decimal" autoComplete="off" value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
              </FormField>
            ))}
          </div>
          <DayPicker label="Measured on" value={measuredOn} onChange={setMeasuredOn} today={today} minDate={addDays(today, -3650)} maxDate={today} locale={settings?.locale} />
          {errors.form && <Alert tone="error">{errors.form}</Alert>}
        </div>
      </Modal>
    </Card>
  );
}

/* ---------- ID proofs (D-153) ---------- */

export function IdProofsCard({ profile }: { profile: CustomerProfile }) {
  const c = profile.customer;
  const online = useOnline();
  const { session } = useSession();
  const { instant } = useStore();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<IdProofKind>('government_id');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<IdProofDTO | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!(ID_PROOF_TYPES as readonly string[]).includes(file.type)) return setError('Use a photo (JPG or PNG) or a PDF.');
    if (file.size > ID_PROOF_MAX_BYTES) return setError('Use a file of 5 MB or less.');
    setUploading(true);
    try {
      await api.customers.uploadIdProof(c.id, file, kind);
      afterCustomerChange(await api.customers.get(c.id));
      toast({ tone: 'success', title: 'ID proof added', description: 'Stored privately.' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  }

  async function view(p: IdProofDTO) {
    setOpening(p.id);
    // Open the tab now (popup blockers allow it on the click), then point it at the short-lived link.
    const tab = window.open('', '_blank');
    try {
      const { url } = await api.customers.idProofUrl(c.id, p.id);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setError(errorMessage(e));
    } finally {
      setOpening(null);
    }
  }

  return (
    <Card padding="md">
      <CardTitle>ID proofs</CardTitle>
      <Alert tone="info" className="mb-3" title="Stored privately">
        Only signed-in staff can open these. Each view uses a link that works for 5 minutes and is recorded. Never share them or save copies on this device.
      </Alert>
      {profile.idProofs.length === 0 ? (
        <p className="mb-3 text-sm text-fg-subtle">No ID proofs on file.</p>
      ) : (
        <ul className="mb-3 flex flex-col divide-y divide-line text-sm">
          {profile.idProofs.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <FileText className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium text-fg">{ID_PROOF_LABEL[p.kind]}</span>
                <span className="truncate text-xs text-fg-subtle">
                  {p.fileName} · {Math.max(1, Math.round(p.size / 1024))} KB · {p.uploadedBy.name}, {instant(p.uploadedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </span>
              <Button variant="ghost" size="sm" leftIcon={<Eye className="size-4" />} loading={opening === p.id} onClick={() => void view(p)} disabled={!online} disabledReason={OFFLINE}>
                View
              </Button>
              <Button variant="ghost" size="sm" leftIcon={<Trash2 className="size-4" />} onClick={() => setRemoving(p)} disabled={!online || session?.user.role !== 'admin'} disabledReason={!online ? OFFLINE : 'Only an admin can remove ID proofs.'}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <FormField label="Document" className="min-w-48 flex-1">
          <Select value={kind} onChange={(e) => setKind(e.target.value as IdProofKind)} options={ID_PROOF_KINDS.map((k) => ({ value: k, label: ID_PROOF_LABEL[k] }))} />
        </FormField>
        <input ref={input} type="file" accept={ID_PROOF_TYPES.join(',')} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void upload(e.target.files?.[0])} />
        <Button variant="outline" leftIcon={<Upload className="size-4" />} loading={uploading} loadingText="Uploading…" onClick={() => input.current?.click()} disabled={!online} disabledReason={OFFLINE}>
          Upload
        </Button>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-subtle">
        <Lock className="size-3.5" aria-hidden="true" /> JPG, PNG or PDF, up to 5 MB.
      </p>
      {error && <p className="mt-2 text-sm font-medium text-danger-text" role="alert">{error}</p>}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Remove this ID proof?"
        description={removing ? `${ID_PROOF_LABEL[removing.kind]} (${removing.fileName}) is deleted from private storage. The removal is recorded.` : undefined}
        confirmLabel="Remove"
        onConfirm={async () => {
          try {
            await api.customers.removeIdProof(c.id, removing!.id);
            afterCustomerChange(await api.customers.get(c.id));
            toast({ tone: 'success', title: 'ID proof removed' });
          } catch (e) {
            toast({ tone: 'error', title: 'Not removed', description: errorMessage(e) });
            throw e;
          }
        }}
      />
    </Card>
  );
}

/* ---------- notes ---------- */

export function CustomerNotesCard({ profile }: { profile: CustomerProfile }) {
  const c = profile.customer;
  const online = useOnline();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const p = await api.customers.update(c.id, { notes: text.trim() });
      afterCustomerChange(p);
      setEditing(false);
      toast({ tone: 'success', title: 'Notes saved' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="md">
      <CardTitle action={!editing && <Button variant="ghost" size="sm" leftIcon={<Pencil className="size-4" />} onClick={() => { setText(c.notes ?? ''); setEditing(true); }} disabled={!online} disabledReason={OFFLINE}>Edit</Button>}>
        Notes
      </CardTitle>
      {editing ? (
        <div className="flex flex-col gap-2">
          <FormField label="Notes" hideLabel hint="Event dates, fitting preferences. Seen by staff only.">
            <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoFocus />
          </FormField>
          {error && <p className="text-sm font-medium text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="dark" size="sm" loading={saving} onClick={() => void save()}>
              Save notes
            </Button>
          </div>
        </div>
      ) : (
        <p className={c.notes ? 'whitespace-pre-line text-sm text-fg' : 'text-sm text-fg-subtle'}>{c.notes || 'No notes yet.'}</p>
      )}
    </Card>
  );
}
