import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { Settings } from './Settings';
import { SETTINGS_TABS, type SettingsTab } from './tabs';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('settings:read');
  const tab = one((await searchParams).tab);
  const initial = SETTINGS_TABS.some((t) => t.value === tab) ? (tab as SettingsTab) : 'profile';
  return <Settings initialTab={initial} />;
}
