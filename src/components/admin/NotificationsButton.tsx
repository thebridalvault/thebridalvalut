'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';

/** Placeholder until notifications exist (Phase 9). Points to the dashboard's "Needs attention". */
export function NotificationsButton() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <IconButton label="Notifications" icon={<Bell />} onClick={() => setOpen(true)} />
      <Drawer open={open} onOpenChange={setOpen} title="Notifications" description="Arriving in Phase 9.">
        <EmptyState
          icon={<Bell />}
          title="No notifications yet"
          description="Overdue returns, unpaid balances and booked-out items are listed under Needs attention on the dashboard."
          action={
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ListChecks className="size-4" />}
              onClick={() => {
                setOpen(false);
                router.push('/admin#needs-attention');
              }}
            >
              Open Needs attention
            </Button>
          }
        />
      </Drawer>
    </>
  );
}
