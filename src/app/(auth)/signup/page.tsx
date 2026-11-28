import type { Metadata } from 'next';
import { RequestAccessForm } from './RequestAccessForm';

export const metadata: Metadata = { title: 'How to get access' };

/* No public sign-up (api-contract §1, D-02): this route sends the admins a request for an invite (D-344). */
export default function SignupPage() {
  return <RequestAccessForm />;
}
