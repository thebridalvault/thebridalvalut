import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ShellPlaceholder } from '@/components/shells/ShellPlaceholder';
import { EMAIL_TEMPLATES } from '@/lib/email-templates';

type Params = Promise<{ template: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { template } = await params;
  const t = EMAIL_TEMPLATES.find((x) => x.key === template);
  return { title: t ? `${t.name} email` : 'Email' };
}

/** D-85: preview placeholder until the templates are written in Phase 9. */
export default async function EmailPreviewPage({ params }: { params: Params }) {
  const { template } = await params;
  const t = EMAIL_TEMPLATES.find((x) => x.key === template);
  if (!t) notFound();
  return (
    <ShellPlaceholder id="AD-08" title={`${t.name} email`} phase={9}>
      <p className="max-w-prose text-base text-fg-secondary">
        {t.when} A live preview with sample data, and the wording to edit, arrive with the email work in Phase 9.
      </p>
      <Link
        href="/admin/settings?tab=emails"
        className="inline-flex min-h-target items-center gap-2 self-start rounded-sm text-sm font-medium text-fg underline underline-offset-4 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to email settings
      </Link>
    </ShellPlaceholder>
  );
}
