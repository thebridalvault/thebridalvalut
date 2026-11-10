'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ChevronLeft, PackageX, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { pageTransition } from '@/lib/motion';
import { api, errorMessage, isApiError, type KioskProductDTO } from '@/services';
import { modeLabel, priceLines, kioskKeys } from './data';
import { DateCheck } from './DateCheck';
import { WishButton } from './HeartButton';
import { KioskGallery } from './KioskGallery';
import { useKiosk } from './KioskSession';
import { WishlistButton } from './WishlistButton';

function Details({ product }: { product: KioskProductDTO }) {
  const { money } = useKiosk();
  const prices = priceLines(product);
  const facts = [
    { label: 'Colour', value: product.colour },
    { label: 'Size', value: product.size },
    { label: 'Category', value: product.categoryName },
  ].filter((f): f is { label: string; value: string } => Boolean(f.value));

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium uppercase tracking-eyebrow text-fg-subtle">
          {product.categoryName} · {modeLabel(product)}
        </p>
        <Dialog.Title className="font-display text-display-lg font-medium text-fg">{product.name}</Dialog.Title>
      </div>

      {prices.length > 0 ? (
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {prices.map((l) => (
            <div key={l.label} className="flex flex-col">
              <dt className="text-sm font-medium uppercase tracking-eyebrow text-fg-subtle">{l.label}</dt>
              <dd className="text-3xl font-semibold tabular text-fg">
                {money(l.amount)}
                <span className="ml-2 text-lg font-normal text-fg-secondary">{l.unit ?? (l.label === 'Rent' ? 'per rental' : '')}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-lg text-fg-secondary">Ask our team about prices{product.rentable && product.sellable ? ' to rent or buy' : ''}.</p>
      )}

      <WishButton product={product} />

      {product.rentable && <DateCheck productId={product.id} productName={product.name} />}

      {(facts.length > 0 || product.tags.length > 0) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-3 text-lg">
          {facts.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-fg-subtle">{f.label}</dt>
              <dd className="text-fg">{f.value}</dd>
            </div>
          ))}
          {product.tags.length > 0 && (
            <div className="contents">
              <dt className="text-fg-subtle">Style</dt>
              <dd className="flex flex-wrap gap-2">
                {product.tags.map((t) => (
                  <span key={t} className="rounded-full bg-surface-muted px-3 py-1 text-base text-fg">
                    {t}
                  </span>
                ))}
              </dd>
            </div>
          )}
        </dl>
      )}

      {product.description && <p className="max-w-prose text-lg leading-relaxed text-fg-secondary">{product.description}</p>}
    </div>
  );
}

function Body({ id, onClose }: { id: string; onClose: () => void }) {
  const online = useOnline();
  const { data, error, pending } = useQuery(kioskKeys.product(id), () => api.kiosk.product(id));
  const removed = isApiError(error, 'NOT_FOUND');
  const product = removed ? undefined : data?.product;

  let content;
  if (product) {
    content = (
      <div className="flex flex-1 flex-col gap-8 px-6 pb-10 md:px-12 lg:min-h-0 lg:flex-row lg:gap-12">
        <div className="h-[56vh] shrink-0 lg:h-auto lg:w-[55%]">
          <KioskGallery key={product.id} images={product.images} label={product.name} />
        </div>
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
          <Details product={product} />
        </div>
      </div>
    );
  } else if (pending) {
    content = (
      <div role="status" aria-busy="true" aria-label="Loading this piece" className="flex flex-1 flex-col gap-8 px-6 md:px-12 lg:flex-row">
        <Dialog.Title className="sr-only">Loading</Dialog.Title>
        <Skeleton className="h-[56vh] w-full rounded-lg lg:h-auto lg:w-[55%]" />
        <div className="flex flex-1 flex-col gap-4">
          <Skeleton className="h-12 w-3/4" />
          <Skeleton shape="text" lines={4} />
        </div>
      </div>
    );
  } else {
    content = (
      <div className="flex flex-1 items-center justify-center px-6">
        <Dialog.Title className="sr-only">{removed ? 'No longer on display' : 'Couldn’t load this piece'}</Dialog.Title>
        {removed ? (
          <EmptyState size="comfortable" icon={<PackageX />} title="This piece is no longer on display" description="Our team can show you similar pieces." action={<Button variant="outline" size="xl" onClick={onClose}>Back to the catalogue</Button>} />
        ) : !online ? (
          <EmptyState size="comfortable" icon={<WifiOff />} title="We’re offline for a moment" description="This piece hasn’t been loaded yet. Pieces you’ve already seen are still here." action={<Button variant="outline" size="xl" onClick={onClose}>Back to the catalogue</Button>} />
        ) : (
          <EmptyState size="comfortable" tone="error" icon={<AlertCircle />} title="We couldn’t load this piece" description={errorMessage(error)} action={<Button variant="outline" size="xl" onClick={onClose}>Back to the catalogue</Button>} />
        )}
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between gap-4 px-6 py-5 md:px-12">
        <Button variant="ghost" size="xl" leftIcon={<ChevronLeft className="size-6" />} onClick={onClose} className="-ml-4">
          Back
        </Button>
        <WishlistButton />
      </div>
      {content}
    </>
  );
}

/**
 * K-04 as a full-screen layer over the catalogue (D-176), so the grid keeps its scroll position
 * and loaded pages underneath. Opens at once from the card's data; refreshes in the background.
 */
export function ProductDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Dialog.Root open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <AnimatePresence>
        {id && (
          <Dialog.Portal forceMount>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.div variants={pageTransition} initial="hidden" animate="show" exit="exit" className="safe-area fixed inset-0 z-modal flex flex-col overflow-y-auto overscroll-contain bg-bg text-fg outline-none lg:overflow-hidden">
                <Body id={id} onClose={onClose} />
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
