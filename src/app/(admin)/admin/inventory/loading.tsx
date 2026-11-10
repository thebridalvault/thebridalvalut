import { TablePageSkeleton } from '@/components/admin/PageSkeletons';

export default function Loading() {
  return <TablePageSkeleton title="Inventory" filters={7} actions={2} />;
}
