'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Heart, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react';
import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { IconButton, type IconButtonVariant } from '@/components/ui/IconButton';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { fadeUp, heartPop, stagger } from '@/lib/motion';
import { cn } from '@/lib/cn';
import { forcedFocus, Group, Section, Specimen, SpecimenGrid } from './parts';

const VARIANTS: ButtonVariant[] = ['primary', 'dark', 'outline', 'ghost', 'subtle'];
const SIZES: ButtonSize[] = ['sm', 'md', 'lg', 'xl'];
const SIZE_NOTE: Record<ButtonSize, string> = { sm: 'sm · 36px', md: 'md · 44px', lg: 'lg · 48px POS', xl: 'xl · 56px kiosk' };

export function Buttons() {
  return (
    <Section id="buttons" title="Buttons" intro="Button.tsx is the only button. Cherry (primary) is for the one main action on a screen; destructive actions use dark with a trash icon.">
      <Group title="Variants × states" note="Hover is forced with the preview-only forceState prop. Focus shows the real ring.">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full min-w-[56rem] text-left">
            <caption className="sr-only">Button variants in each state</caption>
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-fg-secondary">
                <th scope="col" className="p-3 font-semibold">Variant</th>
                {['Default', 'Hover', 'Focus', 'Disabled', 'Loading', 'Success'].map((s) => (
                  <th key={s} scope="col" className="p-3 font-semibold">{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {VARIANTS.map((v) => (
                <tr key={v} className="border-b border-line last:border-0">
                  <th scope="row" className="p-3 text-sm font-medium text-fg">{v}</th>
                  <td className="p-3"><Button variant={v}>Reserve</Button></td>
                  <td className="p-3"><Button variant={v} forceState="hover">Reserve</Button></td>
                  <td className="p-3"><Button variant={v} className={forcedFocus}>Reserve</Button></td>
                  <td className="p-3"><Button variant={v} disabled disabledReason="Choose dates first">Reserve</Button></td>
                  <td className="p-3"><Button variant={v} loading loadingText="Saving">Reserve</Button></td>
                  <td className="p-3"><Button variant={v} success successText="Saved">Reserve</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Group>

      <Group title="With icons">
        <SpecimenGrid>
          <Specimen label="leftIcon (pops on hover)"><Button leftIcon={<Plus className="size-4" />}>Add product</Button></Specimen>
          <Specimen label="rightIcon (nudges on hover)"><Button variant="dark" rightIcon={<ArrowRight className="size-4" />}>Checkout</Button></Specimen>
          <Specimen label="destructive"><Button variant="dark" leftIcon={<Trash2 className="size-4" />}>Delete</Button></Specimen>
          <Specimen label="fullWidth"><Button variant="outline" fullWidth>Load wishlist</Button></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="IconButton" note="label is required (it becomes aria-label and the tooltip). sm draws at 36px with a 44px hit area.">
        <SpecimenGrid>
          {(['ghost', 'outline', 'dark', 'primary', 'subtle'] as IconButtonVariant[]).map((v) => (
            <Specimen key={v} label={v}><IconButton label={`Edit (${v})`} icon={<Pencil />} variant={v} /></Specimen>
          ))}
          <Specimen label="focus"><IconButton label="Search" icon={<Search />} variant="outline" className={forcedFocus} /></Specimen>
          <Specimen label="pressed"><IconButton label="Favourite" icon={<Heart />} pressed /></Specimen>
          <Specimen label="disabled"><IconButton label="Delete" icon={<Trash2 />} variant="outline" disabled /></Specimen>
          <Specimen label="sm / md / lg / xl">
            <span className="flex items-center gap-2">
              {(['sm', 'md', 'lg', 'xl'] as const).map((s) => <IconButton key={s} label={`Add (${s})`} icon={<Plus />} variant="outline" size={s} />)}
            </span>
          </Specimen>
        </SpecimenGrid>
      </Group>
    </Section>
  );
}

const ITEMS = ['Ivory lace mermaid', 'Pearl cathedral veil', 'Crystal hair vine', 'Blush tulle ball gown', 'Silk opera gloves'];

export function MotionShowcase() {
  const { toast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [listKey, setListKey] = useState(0);
  const [liked, setLiked] = useState(false);

  return (
    <Section id="motion" title="Motion" intro="Every Button variant and size in rest, hover (forced), loading and success. Use the reduced-motion switch at the top of the page: movement drops out, fades stay.">
      {VARIANTS.map((v) => (
        <Group key={v} title={`Button · ${v}`}>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full min-w-[48rem] text-left">
              <caption className="sr-only">{`${v} button in every size and state`}</caption>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-fg-secondary">
                  <th scope="col" className="p-3 font-semibold">Size</th>
                  {['Rest', 'Hover (forced)', 'Loading', 'Success'].map((s) => (
                    <th key={s} scope="col" className="p-3 font-semibold">{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SIZES.map((s) => (
                  <tr key={s} className="border-b border-line last:border-0">
                    <th scope="row" className="whitespace-nowrap p-3 text-sm font-medium text-fg">{SIZE_NOTE[s]}</th>
                    <td className="p-3"><Button variant={v} size={s} rightIcon={<ArrowRight className="size-4" />}>Continue</Button></td>
                    <td className="p-3"><Button variant={v} size={s} forceState="hover" rightIcon={<ArrowRight className="size-4" />}>Continue</Button></td>
                    <td className="p-3"><Button variant={v} size={s} loading loadingText="Working">Continue</Button></td>
                    <td className="p-3"><Button variant={v} size={s} success>Continue</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      ))}

      <Group title="Replay">
        <SpecimenGrid>
          <Specimen label="modal · spring.soft"><Button variant="outline" leftIcon={<Play className="size-4" />} onClick={() => setModalOpen(true)}>Open modal</Button></Specimen>
          <Specimen label="drawerRight"><Button variant="outline" leftIcon={<Play className="size-4" />} onClick={() => setDrawerOpen(true)}>Open drawer</Button></Specimen>
          <Specimen label="toast · spring.snappy">
            <Button variant="outline" leftIcon={<Play className="size-4" />} onClick={() => toast({ title: 'Booking saved', description: 'Reserved 14–18 Nov.', tone: 'success' })}>
              Show toast
            </Button>
          </Specimen>
          <Specimen label="stagger + fadeUp"><Button variant="outline" leftIcon={<Play className="size-4" />} onClick={() => setListKey((k) => k + 1)}>Replay list</Button></Specimen>
          <Specimen label="heartPop">
            <motion.button
              type="button"
              variants={heartPop}
              initial="rest"
              whileTap="tap"
              aria-pressed={liked}
              aria-label="Add to wishlist"
              onClick={() => setLiked((l) => !l)}
              className="inline-flex size-12 items-center justify-center rounded-full border border-line-strong bg-surface outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <Heart className={cn('size-5', liked ? 'fill-primary text-primary' : 'text-fg')} aria-hidden="true" />
            </motion.button>
          </Specimen>
        </SpecimenGrid>
        <motion.ul key={listKey} variants={stagger} initial="hidden" animate="show" className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface" aria-label="Stagger demo">
          {ITEMS.map((i) => (
            <motion.li key={i} variants={fadeUp} className="px-4 py-3 text-base text-fg">
              {i}
            </motion.li>
          ))}
        </motion.ul>
      </Group>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title="Hold this gown?"
        description="Motion preset: modal (spring.soft) over the overlay fade."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Not now</Button>
            <Button onClick={() => setModalOpen(false)}>Hold it</Button>
          </>
        }
      >
        Esc, the close button or a click outside all close it. Focus returns to the button that opened it.
      </Modal>
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} title="New customer" description="Motion preset: drawerRight." footer={<Button onClick={() => setDrawerOpen(false)}>Save customer</Button>}>
        <p className="text-base text-fg-secondary">Drawers hold side tasks such as creating a customer or inviting staff, without leaving the screen.</p>
      </Drawer>
    </Section>
  );
}
