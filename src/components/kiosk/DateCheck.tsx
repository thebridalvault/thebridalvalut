'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarCheck, CalendarHeart, CalendarX2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker';
import { Modal } from '@/components/ui/Modal';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { addDays, diffDays } from '@/lib/day';
import { fadeUp } from '@/lib/motion';
import { api, errorMessage } from '@/services';
import { useKioskWishlist } from '@/stores/useKioskWishlist';
import { KIOSK_DATE_CHECK_MAX_DAYS } from '@/lib/kiosk-constants';
import { kioskKeys } from './data';
import { useKiosk } from './KioskSession';

/**
 * K-04 "Check my wedding date" (D-166). Read-only: asks whether the piece is free for the days
 * the customer picks (with the store's cleaning days after them, like a real booking) and shows
 * only yes or no. Nothing is held; the answer can change before staff book it.
 */
export function DateCheck({ productId, productName }: { productId: string; productName: string }) {
  const { today, day, settings } = useKiosk();
  const online = useOnline();
  const eventDate = useKioskWishlist((s) => s.eventDate);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<DateRange>({ start: null, end: null });
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const check = useQuery(range ? kioskKeys.availability(productId, range.from, range.to) : null, () => api.kiosk.availability(productId, range!), { revalidateOnFocus: false });

  if (!today) return null;
  const tooLong = draft.start && draft.end ? diffDays(draft.start, draft.end) + 1 > KIOSK_DATE_CHECK_MAX_DAYS : false;
  const when = range ? (range.from === range.to ? day(range.from, { weekday: 'long', day: 'numeric', month: 'long' }) : `${day(range.from)} to ${day(range.to, { day: 'numeric', month: 'long', year: 'numeric' })}`) : '';

  function openPicker() {
    // Start from the event date on the wishlist, if the customer gave one.
    setDraft(range ? { start: range.from, end: range.to } : eventDate && eventDate >= today! ? { start: eventDate, end: eventDate } : { start: null, end: null });
    setPicking(true);
  }

  const result = check.data && range && check.data.from === range.from && check.data.to === range.to ? check.data : null;

  return (
    <section aria-labelledby="k04-date" className="flex flex-col gap-4 rounded-lg border border-line p-5">
      <div className="flex items-start gap-4">
        <CalendarHeart className="mt-1 size-7 shrink-0 text-primary" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <h2 id="k04-date" className="font-display text-2xl font-medium text-fg">
            Check my wedding date
          </h2>
          <p className="text-base text-fg-secondary">See if this piece is free for your days. Nothing is booked or held.</p>
        </div>
      </div>

      <div aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {range && (check.pending || (!result && check.loading)) ? (
            <motion.p key="checking" variants={fadeUp} initial="hidden" animate="show" exit="hidden" className="flex items-center gap-2 text-lg text-fg-secondary">
              <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Checking {when}…
            </motion.p>
          ) : result?.status === 'free' ? (
            <motion.div key={`free-${when}`} variants={fadeUp} initial="hidden" animate="show" exit="hidden" className="flex items-start gap-3 rounded-md bg-success-subtle p-4 text-success-text">
              <CalendarCheck className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
              <p className="text-lg">
                <span className="font-semibold">Free on {when}.</span> It isn’t held for you yet: add it to your wishlist and our team will confirm it.
              </p>
            </motion.div>
          ) : result?.status === 'booked' ? (
            <motion.div key={`booked-${when}`} variants={fadeUp} initial="hidden" animate="show" exit="hidden" className="flex items-start gap-3 rounded-md bg-warning-subtle p-4 text-warning-text">
              <CalendarX2 className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
              <p className="text-lg">
                <span className="font-semibold">Not free on {when}.</span> Our team can suggest nearby dates or similar pieces.
              </p>
            </motion.div>
          ) : result?.status === 'not_rentable' ? (
            <motion.p key="sale" variants={fadeUp} initial="hidden" animate="show" exit="hidden" className="text-lg text-fg-secondary">
              {productName} is for sale only, so it doesn’t need dates.
            </motion.p>
          ) : range && check.error ? (
            <motion.p key="error" variants={fadeUp} initial="hidden" animate="show" exit="hidden" role="alert" className="text-lg text-danger-text">
              {online ? errorMessage(check.error) : 'You’re offline, so we can’t check dates right now. Our team can check them for you.'}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>

      <Button variant={range ? 'outline' : 'dark'} size="xl" onClick={openPicker} disabled={!online && !range} disabledReason="You’re offline. Dates can’t be checked right now." className="self-start">
        {range ? 'Try other dates' : 'Choose my dates'}
      </Button>

      <Modal
        open={picking}
        onOpenChange={setPicking}
        size="lg"
        title="Choose your dates"
        description="Pick the first and last day you’d have it. One day is fine: tap it twice."
        footer={
          <>
            <Button variant="ghost" size="xl" onClick={() => setPicking(false)}>
              Cancel
            </Button>
            <Button
              size="xl"
              disabled={!draft.start || !draft.end || tooLong || !online}
              disabledReason={!online ? 'You’re offline.' : tooLong ? `Choose up to ${KIOSK_DATE_CHECK_MAX_DAYS} days.` : 'Choose the first and last day.'}
              onClick={() => {
                setRange({ from: draft.start!, to: draft.end! });
                setPicking(false);
              }}
            >
              Check these dates
            </Button>
          </>
        }
      >
        <DateRangePicker
          label="Your dates"
          value={draft}
          onChange={setDraft}
          today={today}
          minDate={today}
          maxDate={addDays(today, 730)}
          neutral
          hideLegend
          summary={
            !draft.start
              ? 'Tap your first day.'
              : !draft.end
                ? 'Now tap your last day, or the same day again for one day.'
                : `${day(draft.start)} to ${day(draft.end)}: ${diffDays(draft.start, draft.end) + 1} ${draft.start === draft.end ? 'day' : 'days'}.`
          }
          locale={settings?.locale}
          className="pb-2"
        />
        {tooLong && (
          <p role="alert" className="pb-2 text-base font-medium text-danger-text">
            Choose up to {KIOSK_DATE_CHECK_MAX_DAYS} days.
          </p>
        )}
      </Modal>
    </section>
  );
}
