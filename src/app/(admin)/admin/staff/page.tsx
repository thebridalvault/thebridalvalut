import type { Metadata } from 'next';
import { StaffManagement } from './StaffManagement';

export const metadata: Metadata = { title: 'Staff' };

export default function StaffPage() {
  return <StaffManagement />;
}
