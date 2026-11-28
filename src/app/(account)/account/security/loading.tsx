import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';

/* Mirrors AccountSecurity: header, then the password and devices cards (D-96). */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading security settings" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      {[0, 1].map((i) => (
        <Card key={i} padding="lg" className="flex max-w-3xl flex-col gap-4">
          <Skeleton className="h-6 w-48" />
          <Skeleton shape="text" lines={2} />
          <Skeleton className="h-10 w-40" />
        </Card>
      ))}
    </div>
  );
}
