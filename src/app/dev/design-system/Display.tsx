'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle, CircleCheck, Inbox, Info, Search, Sparkles, WifiOff } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ImageGallery } from '@/components/ui/ImageGallery';
import { Money } from '@/components/ui/Money';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusPill } from '@/components/ui/StatusPill';
import { Tabs } from '@/components/ui/Tabs';
import { BOOKING_STATUSES, type BookingStatus } from '@/lib/booking-status';
import { Group, Section, Specimen, SpecimenGrid } from './parts';

const IMAGES = [
  { src: '/dev/look-01.svg', alt: 'Ivory lace gown, front view (placeholder)' },
  { src: '/dev/look-02.svg', alt: 'Midnight silk gown (placeholder)' },
  { src: '/dev/look-03.svg', alt: 'Blush tulle gown (placeholder)' },
  { src: '/dev/look-04.svg', alt: 'Pearl veil (placeholder)' },
];

const BADGES: { tone: BadgeTone; label: string; icon?: ReactNode }[] = [
  { tone: 'neutral', label: 'Draft' },
  { tone: 'primary', label: 'New', icon: <Sparkles /> },
  { tone: 'dark', label: 'Rental' },
  { tone: 'success', label: 'In stock', icon: <CircleCheck /> },
  { tone: 'warning', label: 'Low stock', icon: <AlertTriangle /> },
  { tone: 'danger', label: 'Out of service', icon: <AlertTriangle /> },
  { tone: 'info', label: '2 holds', icon: <Info /> },
];

export function Display() {
  const [tab, setTab] = useState('pickups');
  const [cycle, setCycle] = useState(1);
  const cycled: BookingStatus = BOOKING_STATUSES[cycle % BOOKING_STATUSES.length]!;

  return (
    <Section id="display" title="Display" intro="Status is never shown by colour alone: pills carry an icon and a label, badges with meaning carry an icon.">
      <Group title="Tabs" note="Animated underline via layoutId. Arrow keys, Home and End move between tabs.">
        <div className="rounded-lg border border-line bg-surface p-5">
          <Tabs
            label="Bookings"
            value={tab}
            onValueChange={setTab}
            items={[
              { value: 'pickups', label: 'Pickups today', count: 4, content: <p className="text-base text-fg-secondary">4 pickups due today.</p> },
              { value: 'returns', label: 'Returns today', count: 2, content: <p className="text-base text-fg-secondary">2 returns due today.</p> },
              { value: 'overdue', label: 'Overdue', count: 1, content: <p className="text-base text-fg-secondary">1 booking is overdue.</p> },
              { value: 'all', label: 'All', content: <p className="text-base text-fg-secondary">Every booking.</p> },
              { value: 'archived', label: 'Archived', disabled: true },
            ]}
          />
        </div>
      </Group>

      <Group title="StatusPill" note="One variant per booking status. Changing status crossfades (opacity only).">
        <SpecimenGrid>
          {BOOKING_STATUSES.map((s) => (
            <Specimen key={s} label={s}><StatusPill status={s} /></Specimen>
          ))}
          <Specimen label="size sm"><StatusPill status="reserved" size="sm" /></Specimen>
          <Specimen label="live change">
            <span className="flex items-center gap-3">
              <StatusPill status={cycled} />
              <Button size="sm" variant="ghost" onClick={() => setCycle((c) => c + 1)}>Next status</Button>
            </span>
          </Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Alert" note="Inline, icon + text. Error and warning are role=alert; forms move focus to them.">
        <div className="grid gap-3 md:grid-cols-2">
          <Alert tone="error" title="We couldn’t sign you in">Check your email and password and try again.</Alert>
          <Alert tone="warning" title="Sign-in paused">Too many attempts. Try again in 4:59.</Alert>
          <Alert tone="success" title="Password updated">Sign in with your new password.</Alert>
          <Alert tone="info" title="Your session ended">Sign in again to carry on where you left off.</Alert>
        </div>
      </Group>

      <Group title="Badge">
        <SpecimenGrid>
          {BADGES.map((b) => (
            <Specimen key={b.tone} label={b.tone}><Badge tone={b.tone} icon={b.icon}>{b.label}</Badge></Specimen>
          ))}
          <Specimen label="size sm"><Badge size="sm" tone="dark">Sale</Badge></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Money" note="Integer minor units in, store currency out. Currency and minor digits come from StoreSettings; these are demo values.">
        <SpecimenGrid>
          <Specimen label="125000 · GBP · 2"><Money amount={125000} currency="GBP" minorDigits={2} locale="en-GB" className="text-lg" /></Specimen>
          <Specimen label="4999900 · INR · 2"><Money amount={4999900} currency="INR" minorDigits={2} locale="en-IN" className="text-lg" /></Specimen>
          <Specimen label="85000 · JPY · 0"><Money amount={85000} currency="JPY" minorDigits={0} locale="ja-JP" className="text-lg" /></Specimen>
          <Specimen label="−2500 · refund"><Money amount={-2500} currency="USD" minorDigits={2} locale="en-US" className="text-lg" /></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Card">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader eyebrow="Rental" title="Ivory lace mermaid" />
            <p className="text-sm text-fg-secondary">Default card for admin panels and detail summaries.</p>
          </Card>
          <Card tone="muted">
            <CardHeader eyebrow="Deposit held" title={<Money amount={30000} currency="GBP" minorDigits={2} locale="en-GB" />} />
            <p className="text-sm text-fg-secondary">Muted card for KPI tiles.</p>
          </Card>
          <Card tone="dark">
            <p className="text-xs font-medium uppercase tracking-eyebrow text-ink-muted">Kiosk</p>
            <p className="mt-2 font-display text-display-sm">Dark card for attract screens.</p>
          </Card>
          <Card interactive padding="none" className="overflow-hidden md:col-span-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/dev/look-03.svg" alt="" className="aspect-[3/4] w-full object-cover" />
            <div className="p-4">
              <a href="#display" className="font-display text-xl font-medium text-fg outline-none after:absolute after:inset-0">
                Blush tulle ball gown
              </a>
              <p className="text-sm text-fg-secondary">Interactive card: lifts on hover, presses on tap. One link inside.</p>
            </div>
          </Card>
        </div>
      </Group>

      <Group title="Skeleton and EmptyState" note="Skeletons are decorative; the loading region is a role=status with aria-busy and a label.">
        <div className="grid gap-4 md:grid-cols-2">
          <div role="status" aria-busy="true" aria-label="Loading product" className="flex gap-4 rounded-lg border border-line bg-surface p-5">
            <Skeleton className="h-24 w-20" />
            <div className="flex flex-1 flex-col gap-3">
              <Skeleton shape="text" lines={3} />
              <Skeleton shape="circle" className="size-8" />
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState icon={<Inbox />} title="No orders today" description="Sales and rentals you ring up appear here." action={<Button size="sm">New sale</Button>} />
          </div>
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState tone="error" icon={<WifiOff />} title="Couldn't load bookings" description="Check the connection and try again." action={<Button size="sm" variant="outline">Try again</Button>} />
          </div>
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState icon={<Search />} size="comfortable" title="Nothing in this category" description="Comfortable size, for the kiosk." />
          </div>
        </div>
      </Group>

      <Group title="ImageGallery" note="Swipe, arrow keys or thumbnails. kiosk size uses 56px controls.">
        <div className="grid gap-6 md:grid-cols-3">
          <ImageGallery images={IMAGES} label="Ivory lace mermaid" />
          <ImageGallery images={IMAGES.slice(1, 3)} label="Midnight silk" size="kiosk" aspect="square" />
          <ImageGallery images={[]} label="New product" />
        </div>
      </Group>
    </Section>
  );
}
