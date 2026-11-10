import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { focusRing } from '@/components/ui/styles';

/** Trail above a page title. The last item is the current page (not a link). */
export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-fg-secondary">
        {items.map((item, i) => (
          <li key={i} className="inline-flex items-center gap-1">
            {i > 0 && <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden="true" />}
            {item.href ? (
              <Link href={item.href} className={cn('rounded-sm hover:text-fg hover:underline', focusRing)}>
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-fg">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
