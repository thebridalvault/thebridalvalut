import { CatalogueSkeleton } from '@/components/kiosk/Catalogue';
import { Skeleton } from '@/components/ui/Skeleton';

/* Mirrors K-03: search row, chip row, count, then the grid (D-96). */
export default function Loading() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-16 min-w-0 flex-[1_1_20rem] rounded-full" />
        <Skeleton className="h-14 w-36" />
        <Skeleton className="h-14 w-48" />
      </div>
      <div className="flex gap-3 overflow-hidden">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-14 w-32 shrink-0 rounded-full" />
        ))}
      </div>
      <Skeleton className="h-6 w-28" />
      <CatalogueSkeleton />
    </div>
  );
}
