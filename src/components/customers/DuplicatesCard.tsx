'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Copy, GitMerge } from 'lucide-react';
import { useSession } from '@/components/auth/SessionProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { useQuery } from '@/hooks/useQuery';
import { customerDuplicatesKey } from '@/lib/query-keys';
import { api, type CustomerDTO, type DuplicateSuggestion } from '@/services';
import { usePaths } from '@/components/shells/paths';

const MERGE_NOT_READY = 'Merging isn’t connected yet. It needs POST /api/customers/[id]/merge (Admin), planned for a later phase.';

/**
 * Merge-duplicate suggestion (brief item 7, a UI stub, D-156): other customers with the same
 * phone (last 10 digits) or email. "Review" compares the two records; the merge button stays
 * disabled with the reason until the merge endpoint exists. "Not a duplicate" hides a
 * suggestion for this visit only.
 */
export function DuplicatesCard({ customer }: { customer: CustomerDTO }) {
  const paths = usePaths();
  const { data } = useQuery(customerDuplicatesKey(customer.id), () => api.customers.duplicates(customer.id));
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [review, setReview] = useState<DuplicateSuggestion | null>(null);
  const items = (data?.items ?? []).filter((d) => !dismissed.includes(d.customer.id));
  if (!items.length) return null;

  return (
    <Card padding="md" className="border border-warning bg-warning-subtle">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
        <Copy className="size-4" aria-hidden="true" />
        Possible {items.length === 1 ? 'duplicate' : 'duplicates'}
      </h2>
      <ul className="flex flex-col gap-2 text-sm">
        {items.map((d) => (
          <li key={d.customer.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <Link href={paths.customer(d.customer.id)} className="font-medium text-fg underline underline-offset-4">
                {d.customer.name}
              </Link>{' '}
              <span className="text-fg-secondary">has the same {d.matchedOn.join(' and ')}.</span>
            </span>
            <span className="flex gap-1">
              <Button variant="outline" size="sm" leftIcon={<GitMerge className="size-4" />} onClick={() => setReview(d)}>
                Review
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDismissed((x) => [...x, d.customer.id])}>
                Not a duplicate
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {review && <MergeReview current={customer} other={review} onClose={() => setReview(null)} onNotDuplicate={() => { setDismissed((x) => [...x, review.customer.id]); setReview(null); }} />}
    </Card>
  );
}

function MergeReview({ current, other, onClose, onNotDuplicate }: { current: CustomerDTO; other: DuplicateSuggestion; onClose: () => void; onNotDuplicate: () => void }) {
  const { session } = useSession();
  const rows: [string, keyof CustomerDTO][] = [
    ['Name', 'name'],
    ['Phone', 'phone'],
    ['Email', 'email'],
    ['Notes', 'notes'],
  ];
  const matched = new Set<string>(other.matchedOn);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title="Review possible duplicate"
      description={`Same ${other.matchedOn.join(' and ')}. Merging would move ${other.customer.name}’s bookings and orders into this record and keep the history of both.`}
      footer={
        <>
          <Button variant="ghost" onClick={onNotDuplicate}>
            Not a duplicate
          </Button>
          <Button variant="dark" leftIcon={<GitMerge className="size-4" />} disabled disabledReason={session?.user.role === 'admin' ? MERGE_NOT_READY : 'Only an admin can merge customers.'} aria-describedby="merge-why">
            Merge into this customer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-fg">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">The two customer records side by side</caption>
            <thead>
              <tr className="text-left text-fg-secondary">
                <th scope="col" className="w-24 py-1 font-medium">
                  <span className="sr-only">Field</span>
                </th>
                <th scope="col" className="py-1 font-medium">This customer</th>
                <th scope="col" className="py-1 font-medium">Possible duplicate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, key]) => (
                <tr key={key} className="border-t border-line align-top">
                  <th scope="row" className="py-2 pr-2 text-left font-medium text-fg-secondary">
                    {label}
                    {matched.has(key) && <span className="block text-xs font-normal text-warning-text">Same</span>}
                  </th>
                  <td className="py-2 pr-2">{String(current[key] ?? '—')}</td>
                  <td className="py-2">{String(other.customer[key] ?? '—')}</td>
                </tr>
              ))}
              <tr className="border-t border-line">
                <th scope="row" className="py-2 pr-2 text-left font-medium text-fg-secondary">
                  Bookings
                </th>
                <td className="py-2 pr-2 text-fg-subtle">See below</td>
                <td className="py-2 tabular">{other.bookingCount}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p id="merge-why" className="text-sm text-fg-subtle">
          {session?.user.role === 'admin' ? MERGE_NOT_READY : 'Only an admin can merge customers.'}
        </p>
      </div>
    </Modal>
  );
}
