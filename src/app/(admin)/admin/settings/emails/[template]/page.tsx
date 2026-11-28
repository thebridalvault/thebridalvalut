import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EMAIL_TEMPLATES, isEmailTemplateKey } from '@/lib/email-templates';
import { EmailPreview } from './EmailPreview';
import { requirePageAuth } from '@/server/page-auth';

type Params = Promise<{ template: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { template } = await params;
  const t = EMAIL_TEMPLATES.find((x) => x.key === template);
  return { title: t ? `${t.name} email` : 'Email' };
}

/** AD-13: email preview at desktop and mobile widths (D-85, D-200). Unknown template → 404. */
export default async function EmailPreviewPage({ params }: { params: Params }) {
  await requirePageAuth('settings:read');
  const { template } = await params;
  if (!isEmailTemplateKey(template)) notFound();
  return <EmailPreview key={template} templateKey={template} />;
}
