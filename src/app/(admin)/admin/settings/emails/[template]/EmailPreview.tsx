'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertCircle, Monitor, Send, Smartphone } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { EmailPreviewSkeleton } from '@/components/admin/PageSkeletons';
import { useSession } from '@/components/auth/SessionProvider';
import { DocPreview } from '@/components/print/DocPreview';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useToast } from '@/components/ui/Toast';
import { focusRing } from '@/components/ui/styles';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { cn } from '@/lib/cn';
import { EMAIL_TEMPLATES, type EmailTemplateKey } from '@/lib/email-templates';
import { sampleEmailData } from '@/lib/email/samples';
import { renderEmail, type RenderedEmail } from '@/lib/email/templates';
import { api, errorMessage } from '@/services';
import { fieldErrors } from '@/services/errors';

/** Widths the email is checked at: a desktop client's reading pane and a common phone. */
const VIEWPORTS = { desktop: 680, mobile: 375 } as const;

/**
 * AD-13 (D-85, D-200): one email with sample data and the store's real settings, at desktop and
 * mobile widths side by side, its plain-text part, and a test send. Other templates are a click away.
 */
export function EmailPreview({ templateKey }: { templateKey: EmailTemplateKey }) {
  const meta = EMAIL_TEMPLATES.find((t) => t.key === templateKey)!;
  const q = useQuery('settings', () => api.settings.get());
  const today = useStoreToday(q.data?.timezone);
  const [view, setView] = useState<'html' | 'text'>('html');
  const [sending, setSending] = useState(false);

  const email: RenderedEmail | null = useMemo(() => {
    const s = q.data;
    if (!s || !today) return null;
    const data = sampleEmailData(today, { lateFee: s.rental.lateFee, reviewUrl: s.emailSender.reviewUrl, origin: typeof window === 'undefined' ? '' : window.location.origin });
    return renderEmail(templateKey, data[templateKey] as never, {
      store: { storeName: s.storeName, address: s.address, phone: s.phone, email: s.email },
      currency: s.currency,
      currencyMinorDigits: s.currencyMinorDigits,
      locale: s.locale,
      timezone: s.timezone,
    });
  }, [q.data, today, templateKey]);

  const crumbs = [
    { label: 'Settings', href: '/admin/settings' },
    { label: 'Emails', href: '/admin/settings?tab=emails' },
    { label: meta.name },
  ];

  if (q.error && !q.data) {
    return (
      <>
        <Breadcrumbs items={crumbs} />
        <EmptyState tone="error" size="comfortable" icon={<AlertCircle />} title="Couldn’t load the store settings" description={errorMessage(q.error)} action={<Button variant="outline" size="sm" onClick={q.reload}>Try again</Button>} />
      </>
    );
  }
  if (!email || !q.data) return <EmailPreviewSkeleton />;
  const s = q.data;

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-prose flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-display-md font-medium text-fg">{meta.name}</h1>
            <Badge size="sm">{meta.audience}</Badge>
            <Badge size="sm" tone="neutral">
              {meta.trigger === 'scheduled' ? 'Scheduled' : 'Sent on an action'}
            </Badge>
          </div>
          <p className="text-sm text-fg-secondary">{meta.when} Shown with sample data and this store’s settings.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Version"
            value={view}
            onValueChange={setView}
            options={[
              { value: 'html', label: 'Designed' },
              { value: 'text', label: 'Plain text' },
            ]}
          />
          <Button variant="dark" leftIcon={<Send className="size-4" />} onClick={() => setSending(true)}>
            Send a test
          </Button>
        </div>
      </header>

      <nav aria-label="Email templates" className="mb-6">
        <ul className="flex flex-wrap gap-2">
          {EMAIL_TEMPLATES.map((t) => (
            <li key={t.key}>
              <Link
                href={`/admin/settings/emails/${t.key}`}
                aria-current={t.key === templateKey ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center rounded-full border px-3 text-sm',
                  focusRing,
                  t.key === templateKey ? 'border-ink bg-ink font-medium text-white' : 'border-line-strong text-fg hover:bg-surface-muted'
                )}
              >
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <dl className="mb-6 grid gap-x-6 gap-y-2 rounded-lg border border-line bg-surface p-4 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-fg-subtle">From</dt>
        <dd className="text-fg">
          {s.emailSender.fromName} &lt;{s.emailSender.fromAddress}&gt;
        </dd>
        <dt className="text-fg-subtle">Subject</dt>
        <dd className="font-medium text-fg">{email.subject}</dd>
        <dt className="text-fg-subtle">Inbox preview</dt>
        <dd className="text-fg-secondary">{email.preheader}</dd>
      </dl>

      {view === 'text' ? (
        <pre className="max-w-prose overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-surface p-5 font-sans text-sm leading-6 text-fg">{email.text}</pre>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_auto]">
          <Frame label="Desktop" icon={<Monitor className="size-4" />} width={VIEWPORTS.desktop} html={email.html} />
          <Frame label="Mobile" icon={<Smartphone className="size-4" />} width={VIEWPORTS.mobile} html={email.html} phone />
        </div>
      )}

      {sending && <TestSendModal templateKey={templateKey} name={meta.name} onClose={() => setSending(false)} />}
    </>
  );
}

/** The email in an iframe at a true viewport width (so its media query applies), scaled to fit. */
function Frame({ label, icon, width, html, phone }: { label: string; icon: ReactNode; width: number; html: string; phone?: boolean }) {
  const [height, setHeight] = useState(640);
  return (
    <section aria-label={`${label} preview, ${width} pixels wide`} className="flex min-w-0 flex-col gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium text-fg-secondary">
        {icon} {label} <span className="tabular text-fg-subtle">· {width} px</span>
      </h2>
      <div className={cn('rounded-lg border border-line bg-surface-muted p-3', phone && 'xl:w-[calc(375px+1.5rem+2px)]')}>
        <DocPreview>
          <iframe
            title={`${label} preview of the email`}
            srcDoc={html}
            // Same origin lets the frame report its height; no script runs inside (no allow-scripts).
            sandbox="allow-same-origin allow-popups"
            style={{ width, height, border: 0, display: 'block' }}
            className={cn('bg-surface', phone && 'rounded-xl')}
            onLoad={(e) => {
              const doc = e.currentTarget.contentDocument;
              if (doc) setHeight(Math.max(320, doc.documentElement.scrollHeight));
            }}
          />
        </DocPreview>
      </div>
    </section>
  );
}

function TestSendModal({ templateKey, name, onClose }: { templateKey: EmailTemplateKey; name: string; onClose: () => void }) {
  const { session } = useSession();
  const online = useOnline();
  const { toast } = useToast();
  const [to, setTo] = useState(session?.user.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.emails.sendTest({ template: templateKey, to });
      toast({ tone: 'success', title: `Test sent to ${r.to}`, description: 'It should arrive within a minute. Check the spam folder if it doesn’t.' });
      onClose();
    } catch (e) {
      setError(fieldErrors(e).to ?? errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="sm"
      title={`Send a test: ${name}`}
      description="Sends this email with the sample data and “[Test]” in the subject."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="test-send" variant="dark" loading={busy} loadingText="Sending" disabled={!online} disabledReason="You’re offline.">
            Send test
          </Button>
        </>
      }
    >
      <form
        id="test-send"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <FormField label="Send to" error={error ?? undefined} hint="Your own address by default.">
          <Input type="email" inputMode="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
        </FormField>
      </form>
    </Modal>
  );
}
