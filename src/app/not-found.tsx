import type { Metadata } from 'next';
import { ButtonLink } from '@/components/ui/Button';
import { SystemPage } from '@/components/shells/SystemPage';

export const metadata: Metadata = { title: 'Page not found' };

/* S-02. `/` sends each person to their role's home (or sign-in), so it's the one safe way back. */
export default function NotFound() {
  return (
    <SystemPage
      eyebrow="Error 404"
      title="We couldn’t find that page"
      description="The link may be old, or the page may have moved."
      actions={<ButtonLink href="/" variant="dark">Go to the home page</ButtonLink>}
    />
  );
}
