import Link from 'next/link';
import { Compass } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center bg-bg p-6">
      <EmptyState
        size="comfortable"
        icon={<Compass />}
        title="We couldn't find that page"
        description="The link may be old, or the page may have moved."
        action={
          <Link href="/" className="inline-flex min-h-target items-center rounded-sm text-base font-medium text-fg underline underline-offset-4 outline-none hover:text-primary-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            Go to the home page
          </Link>
        }
      />
    </main>
  );
}
