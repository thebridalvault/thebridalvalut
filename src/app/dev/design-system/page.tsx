import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DesignSystem } from './DesignSystem';

export const metadata: Metadata = { title: 'Design system', robots: { index: false } };

export default function DesignSystemPage() {
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_ENABLE_DESIGN_SYSTEM !== 'true') notFound();
  return <DesignSystem />;
}
