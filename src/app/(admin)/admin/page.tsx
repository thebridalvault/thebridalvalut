import type { Metadata } from 'next';
import { Dashboard } from './Dashboard';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function AdminDashboardPage() {
  await requirePageAuth(['admin:access', 'dashboard:read']);
  return <Dashboard />;
}
