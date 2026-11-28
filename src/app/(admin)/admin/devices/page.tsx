import type { Metadata } from 'next';
import { requirePageAuth } from '@/server/page-auth';
import { DevicesList } from './DevicesList';

export const metadata: Metadata = { title: 'Kiosk devices' };

export default async function DevicesPage() {
  await requirePageAuth('devices:manage');
  return <DevicesList />;
}
