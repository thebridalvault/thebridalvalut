'use client';

import { useRouter } from 'next/navigation';
import { ArrowRight, LogIn, ShieldAlert } from 'lucide-react';
import { AuthCard } from '@/components/auth/AuthCard';
import { useSession } from '@/components/auth/SessionProvider';
import { Button } from '@/components/ui/Button';
import { ROLE_HOME } from '@/lib/auth';

const HOME_LABEL = { admin: 'Go to the dashboard', staff: 'Go to the POS' } as const;

/** 403: signed in, but this area belongs to another role. */
export function Unauthorized({ from }: { from?: string }) {
  const { session, signOut } = useSession();
  const router = useRouter();
  const role = session?.user.role;

  return (
    <AuthCard
      icon={<ShieldAlert />}
      title="You don’t have access to this page"
      description={
        session
          ? `You’re signed in as ${session.user.name} (${role === 'admin' ? 'Admin' : 'Staff'}). This area is for admins. If you need it, ask an admin.`
          : 'This area needs a different account.'
      }
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        {role && (
          <Button size="lg" variant="dark" rightIcon={<ArrowRight className="size-4" />} onClick={() => router.push(ROLE_HOME[role])}>
            {HOME_LABEL[role]}
          </Button>
        )}
        <Button
          size="lg"
          variant="outline"
          leftIcon={<LogIn className="size-4" />}
          onClick={async () => {
            await signOut();
            router.push(`/login${from ? `?next=${encodeURIComponent(from)}` : ''}`);
          }}
        >
          Sign in as someone else
        </Button>
      </div>
    </AuthCard>
  );
}
