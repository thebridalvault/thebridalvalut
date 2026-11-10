import { Skeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading email preview" className="flex flex-col gap-4">
      <Skeleton shape="text" className="w-40" />
      <Skeleton className="h-10 w-80" />
      <Skeleton shape="text" lines={2} className="max-w-prose" />
    </div>
  );
}
