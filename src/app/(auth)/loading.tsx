import { Skeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex w-full max-w-modal-sm flex-col gap-5 rounded-lg bg-surface p-8 shadow-md">
      <Skeleton className="h-8 w-48" />
      <Skeleton shape="text" lines={2} />
      <Skeleton className="h-control w-full" />
      <Skeleton className="h-control w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
