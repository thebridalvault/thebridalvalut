'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarHeart, Heart, PenLine, Send, X } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DayPicker } from '@/components/ui/DayPicker';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ProductImage } from '@/components/ui/ProductImage';
import { Textarea } from '@/components/ui/Textarea';
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey';
import { useOnline } from '@/hooks/useOnline';
import { addDays } from '@/lib/day';
import { cartLine } from '@/lib/motion';
import { api, errorMessage, isApiError } from '@/services';
import { needsModeChoice, useKioskWishlist, type WishItem } from '@/stores/useKioskWishlist';
import { WISHLIST_NAME_MAX, WISHLIST_NOTE_MAX, wishlistContactSchema } from '@/validators/kiosk';
import { Chip } from './Chip';
import { priceLines } from './data';
import { useKiosk } from './KioskSession';

function Row({ item }: { item: WishItem }) {
  const { money } = useKiosk();
  const remove = useKioskWishlist((s) => s.remove);
  const setNote = useKioskWishlist((s) => s.setNote);
  const setMode = useKioskWishlist((s) => s.setMode);
  const [editing, setEditing] = useState(false);
  const { product, note, mode } = item;
  const prices = priceLines(product).map((l) => `${l.label} ${money(l.amount)}${l.unit ? ` ${l.unit}` : ''}`);
  return (
    <motion.li variants={cartLine} initial="hidden" animate="show" exit="exit" className="overflow-hidden border-b border-line last:border-b-0">
      <div className="flex gap-4 py-4">
        <ProductImage src={product.image?.url} alt="" sizes="80px" blurDataURL={product.image?.placeholder} emptyLabel="" className="w-20 shrink-0 rounded-md" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">{product.categoryName}</p>
          <p className="font-display text-xl font-medium leading-tight text-fg">{product.name}</p>
          {prices.length > 0 && <p className="text-sm tabular text-fg-secondary">{prices.join(' · ')}</p>}
          {needsModeChoice(product) ? (
            <div role="group" aria-label={`Rent or buy ${product.name}`} className="mt-2 flex gap-2">
              <Chip selected={mode === 'rent'} onClick={() => setMode(product.id, 'rent')}>
                Rent
              </Chip>
              <Chip selected={mode === 'sale'} onClick={() => setMode(product.id, 'sale')}>
                Buy
              </Chip>
            </div>
          ) : (
            <p className="text-sm font-medium text-fg">{mode === 'rent' ? 'To rent' : 'To buy'}</p>
          )}
          {editing ? (
            <FormField label={`Note for ${product.name}`} hideLabel hint={`${note.length} of ${WISHLIST_NOTE_MAX} characters`} className="mt-2">
              <Textarea
                autoFocus
                rows={2}
                maxLength={WISHLIST_NOTE_MAX}
                value={note}
                placeholder="e.g. For the sangeet. Can it be altered?"
                enterKeyHint="done"
                onChange={(e) => setNote(product.id, e.target.value)}
                onBlur={() => setEditing(false)}
              />
            </FormField>
          ) : note ? (
            <button type="button" onClick={() => setEditing(true)} className="mt-1 rounded-md bg-surface-muted px-3 py-2 text-left text-base text-fg-secondary">
              <span className="sr-only">Edit note: </span>“{note}”
            </button>
          ) : (
            <Button variant="ghost" size="xl" leftIcon={<PenLine className="size-5" />} onClick={() => setEditing(true)} className="-ml-4 self-start">
              Add a note
            </Button>
          )}
        </div>
        <IconButton label={`Remove ${product.name}`} icon={<X />} size="xl" onClick={() => remove(product.id)} />
      </div>
    </motion.li>
  );
}

function EventDate() {
  const { today, day, settings } = useKiosk();
  const eventDate = useKioskWishlist((s) => s.eventDate);
  const setEventDate = useKioskWishlist((s) => s.setEventDate);
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="k05-date" className="flex flex-col gap-2">
      <h3 id="k05-date" className="text-base font-semibold text-fg">
        Your event date <span className="font-normal text-fg-subtle">(optional)</span>
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="xl" leftIcon={<CalendarHeart className="size-5" />} onClick={() => setOpen(true)} disabled={!today}>
          {eventDate ? day(eventDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : 'Add your date'}
        </Button>
        {eventDate && (
          <Button variant="ghost" size="xl" onClick={() => setEventDate(null)}>
            Remove
          </Button>
        )}
      </div>
      {today && (
        <Modal open={open} onOpenChange={setOpen} size="md" title="When is your event?" description="It helps our team check dates for you. Nothing is booked.">
          <DayPicker
            label="Event date"
            locale={settings?.locale}
            today={today}
            minDate={today}
            maxDate={addDays(today, 730)}
            value={eventDate}
            onChange={(d) => {
              setEventDate(d);
              setOpen(false);
            }}
            className="pb-4"
          />
        </Modal>
      )}
    </section>
  );
}

type DetailErrors = Partial<Record<'customerName' | 'phone', string>>;

/** D-184: name and mobile are required, so our team can find the list in the POS queue. */
function Details({ errors, onEdit }: { errors: DetailErrors; onEdit: (field: keyof DetailErrors) => void }) {
  const customerName = useKioskWishlist((s) => s.customerName);
  const phone = useKioskWishlist((s) => s.phone);
  const setCustomerName = useKioskWishlist((s) => s.setCustomerName);
  const setPhone = useKioskWishlist((s) => s.setPhone);
  return (
    <section aria-labelledby="k05-details" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="k05-details" className="text-base font-semibold text-fg">
          Your details
        </h3>
        <p className="text-sm text-fg-secondary">So our team can find your list at the counter. We use them only to help you with this visit.</p>
      </div>
      <FormField label="Your name" error={errors.customerName} required>
        <Input
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          maxLength={WISHLIST_NAME_MAX}
          value={customerName}
          onChange={(e) => {
            setCustomerName(e.target.value);
            onEdit('customerName');
          }}
        />
      </FormField>
      <FormField label="Mobile number" error={errors.phone} required>
        <Input
          type="tel"
          inputMode="tel"
          autoComplete="off"
          enterKeyHint="done"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            onEdit('phone');
          }}
          placeholder="+91 98200 12345"
        />
      </FormField>
    </section>
  );
}

/** K-05: the wishlist as a drawer on every browsing screen (D-176). Lives on the device until "Send to staff". */
export function WishlistDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const online = useOnline();
  const items = useKioskWishlist((s) => s.items);
  const eventDate = useKioskWishlist((s) => s.eventDate);
  const customerName = useKioskWishlist((s) => s.customerName);
  const phone = useKioskWishlist((s) => s.phone);
  const remove = useKioskWishlist((s) => s.remove);
  const markSent = useKioskWishlist((s) => s.markSent);
  const attempt = useIdempotencyKey();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<DetailErrors>({});

  async function send() {
    setError(null);
    const contact = wishlistContactSchema.safeParse({ customerName, phone });
    if (!contact.success) {
      const next: DetailErrors = {};
      for (const issue of contact.error.issues) {
        const field = issue.path[0] as keyof DetailErrors;
        next[field] ??= issue.message;
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    setSending(true);
    try {
      const result = await api.kiosk.createWishlist(
        {
          ...contact.data,
          items: items.map((i) => ({ productId: i.product.id, mode: i.mode, ...(i.note.trim() ? { note: i.note.trim() } : {}) })),
          ...(eventDate ? { eventDate } : {}),
        },
        { idempotencyKey: attempt.get() }
      );
      attempt.reset();
      markSent(result);
      onOpenChange(false);
      router.push(`/kiosk/wishlist/${result.code}`);
    } catch (e) {
      const gone = isApiError(e, 'VALIDATION_FAILED') ? (e.details?.unavailableProductIds as string[] | undefined) : undefined;
      if (gone?.length) {
        gone.forEach(remove);
        setError(`We took out ${gone.length === 1 ? 'an item that’s' : `${gone.length} items that are`} no longer available. Check your list, then send it again.`);
      } else if (isApiError(e, 'NETWORK')) setError('We couldn’t reach our system. Check with a member of our team, or try again in a moment.');
      else setError(errorMessage(e));
      // A changed list is a new attempt; a lost connection retries the same one.
      if (!isApiError(e, 'NETWORK')) attempt.reset();
    } finally {
      setSending(false);
    }
  }

  const count = items.length;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Your wishlist"
      description={count ? `${count} ${count === 1 ? 'piece' : 'pieces'}. Send the list to our team when you’re ready.` : undefined}
      className="max-w-[34rem]"
      footer={
        count > 0 && (
          <div className="flex w-full flex-col gap-3">
            {error && (
              <Alert tone="error" title="Not sent">
                {error}
              </Alert>
            )}
            <p className="text-sm text-fg-secondary">Your list goes straight to our team at the counter. Nothing is reserved until they confirm it with you.</p>
            <Button
              size="xl"
              fullWidth
              leftIcon={<Send className="size-5" />}
              loading={sending}
              loadingText="Sending"
              disabled={!online}
              disabledReason="You’re offline. Your list is kept here; send it when the connection is back."
              onClick={() => void send()}
            >
              Send to staff
            </Button>
            {!online && <p className="text-sm font-medium text-warning-text">You’re offline. Your list is kept here; send it when the connection is back.</p>}
          </div>
        )
      }
    >
      {count === 0 ? (
        <EmptyState
          size="comfortable"
          icon={<Heart />}
          title="Your wishlist is empty"
          description="Tap the heart on anything you love. You can send the list to our team from here."
          action={
            <Button variant="outline" size="xl" onClick={() => onOpenChange(false)}>
              Keep browsing
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-8 pb-4">
          <ul aria-label="Wishlist items">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <Row key={item.product.id} item={item} />
              ))}
            </AnimatePresence>
          </ul>
          <EventDate />
          <Details errors={fieldErrors} onEdit={(f) => setFieldErrors((e) => ({ ...e, [f]: undefined }))} />
        </div>
      )}
    </Drawer>
  );
}
