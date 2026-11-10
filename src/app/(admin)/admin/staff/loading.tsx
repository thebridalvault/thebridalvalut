import { TablePageSkeleton } from '@/components/admin/PageSkeletons';

export default function Loading() {
  return <TablePageSkeleton title="Staff" filters={2} actions={1} />;
}
