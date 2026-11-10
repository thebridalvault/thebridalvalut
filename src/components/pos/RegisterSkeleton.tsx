import { Skeleton } from '@/components/ui/Skeleton';

/** First load of the register: the same three columns, so nothing jumps when it renders (D-96). */
export function RegisterSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the register" className="grid h-full min-h-0 gap-3 lg:grid-cols-[minmax(17rem,1fr)_minmax(0,1.45fr)_minmax(19rem,1fr)]">
      <div className="flex flex-col gap-3">
        <Skeleton shape="text" className="w-2/3" />
        <Skeleton className="h-12" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-64 lg:h-full" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-64 flex-1" />
      </div>
    </div>
  );
}
