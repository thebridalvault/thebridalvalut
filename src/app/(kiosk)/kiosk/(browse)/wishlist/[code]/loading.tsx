import { Skeleton } from '@/components/ui/Skeleton';

/* Mirrors K-06: message and code on one side, the QR on the other (D-96). */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading your code" className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-10 py-6 lg:flex-row lg:gap-16">
      <div className="flex flex-col items-center gap-6 lg:flex-1 lg:items-start">
        <Skeleton shape="circle" className="size-20" />
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-20 w-96 max-w-full" />
      </div>
      <Skeleton className="size-56 md:size-64" />
    </div>
  );
}
