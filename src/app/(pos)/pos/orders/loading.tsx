import { TablePageSkeleton } from '@/components/admin/PageSkeletons';

export default function Loading() {
  return <TablePageSkeleton title="Orders" filters={3} />;
}
