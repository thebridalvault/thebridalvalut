'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Drawer } from '@/components/ui/Drawer';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast, type ToastTone } from '@/components/ui/Toast';
import { Group, Section, Specimen, SpecimenGrid } from './parts';

const TOASTS: Record<ToastTone, { title: string; description: string }> = {
  success: { title: 'Payment recorded', description: 'Card payment of the full balance.' },
  info: { title: 'Wishlist loaded', description: '3 items from code K7QX2M.' },
  warning: { title: 'Late return', description: 'This return collides with the next booking.' },
  error: { title: 'Email failed', description: 'The receipt could not be sent. It stays until dismissed.' },
};

export function Overlays() {
  const { toast } = useToast();
  const [modal, setModal] = useState(false);
  const [locked, setLocked] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [confirm, setConfirm] = useState<'destructive' | 'normal' | 'failing' | null>(null);

  return (
    <Section id="overlays" title="Overlays" intro="Modal, Drawer and ConfirmDialog are built on Radix Dialog: focus is trapped, the page behind is inert, and focus returns on close.">
      <Group title="Modal and Drawer">
        <SpecimenGrid>
          <Specimen label="modal"><Button variant="outline" onClick={() => setModal(true)}>Open modal</Button></Specimen>
          <Specimen label="modal · not dismissible"><Button variant="outline" onClick={() => setLocked(true)}>Submitting payment</Button></Specimen>
          <Specimen label="drawer (form)"><Button variant="outline" onClick={() => setDrawer(true)}>Invite staff</Button></Specimen>
        </SpecimenGrid>
      </Group>
      <Group title="ConfirmDialog" note="Destructive uses the black dark Button with a trash icon, never cherry. Focus starts on Cancel.">
        <SpecimenGrid>
          <Specimen label="destructive"><Button variant="outline" onClick={() => setConfirm('destructive')}>Remove line</Button></Specimen>
          <Specimen label="confirm (non-destructive)"><Button variant="outline" onClick={() => setConfirm('normal')}>Mark ready</Button></Specimen>
          <Specimen label="async, fails"><Button variant="outline" onClick={() => setConfirm('failing')}>Void order</Button></Specimen>
        </SpecimenGrid>
      </Group>
      <Group title="Toast" note="Polite live region for most tones, assertive for errors. Errors stay until dismissed; others pause on hover or focus.">
        <SpecimenGrid>
          {(Object.keys(TOASTS) as ToastTone[]).map((tone) => (
            <Specimen key={tone} label={tone}>
              <Button variant="outline" onClick={() => toast({ ...TOASTS[tone], tone })}>Show {tone}</Button>
            </Specimen>
          ))}
          <Specimen label="with action">
            <Button variant="outline" onClick={() => toast({ title: 'Line removed', tone: 'info', action: { label: 'Undo', onClick: () => toast({ title: 'Line restored', tone: 'success' }) } })}>
              Show with undo
            </Button>
          </Specimen>
        </SpecimenGrid>
      </Group>

      <Modal open={modal} onOpenChange={setModal} title="Extend booking" description="Pick a new return date." footer={<><Button variant="ghost" onClick={() => setModal(false)}>Cancel</Button><Button onClick={() => setModal(false)}>Extend</Button></>}>
        The picker and the fee quote go here in Phase 7.
      </Modal>
      <Modal open={locked} onOpenChange={setLocked} title="Taking payment" dismissible={false} footer={<Button variant="dark" onClick={() => setLocked(false)}>Finish demo</Button>}>
        Esc and outside clicks are ignored while money is moving.
      </Modal>
      <Drawer open={drawer} onOpenChange={setDrawer} title="Invite staff" description="They get an email to set a password." footer={<><Button variant="ghost" onClick={() => setDrawer(false)}>Cancel</Button><Button onClick={() => setDrawer(false)}>Send invite</Button></>}>
        <div className="flex flex-col gap-4">
          <FormField label="Name" required><Input autoComplete="off" /></FormField>
          <FormField label="Email" required hint="Must be unique."><Input type="email" autoComplete="off" /></FormField>
        </div>
      </Drawer>
      <ConfirmDialog
        open={confirm === 'destructive'}
        onOpenChange={(o) => !o && setConfirm(null)}
        destructive
        title="Remove this line?"
        description="Ivory lace mermaid will be taken out of the cart."
        confirmLabel="Remove"
        onConfirm={() => new Promise((r) => setTimeout(r, 700))}
      />
      <ConfirmDialog
        open={confirm === 'normal'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Mark as ready?"
        description="This ends the cleaning buffer early so the item can be rented again."
        confirmLabel="Mark ready"
        onConfirm={() => { toast({ title: 'Marked ready', tone: 'success' }); }}
      />
      <ConfirmDialog
        open={confirm === 'failing'}
        onOpenChange={(o) => !o && setConfirm(null)}
        destructive
        title="Void this order?"
        description="Payments stay on record. This can't be undone."
        confirmLabel="Void order"
        onConfirm={async () => {
          await new Promise((r) => setTimeout(r, 600));
          toast({ title: 'Could not void the order', description: 'The server said no (demo). The dialog stays open.', tone: 'error' });
          throw new Error('demo');
        }}
      />
    </Section>
  );
}
