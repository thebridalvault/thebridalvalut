'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail, Search } from 'lucide-react';
import { BarcodeInput, type ScanStatus } from '@/components/ui/BarcodeInput';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Combobox } from '@/components/ui/Combobox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Select } from '@/components/ui/Select';
import { Stepper } from '@/components/ui/Stepper';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { forcedFocus, Group, Section, Specimen, SpecimenGrid } from './parts';

const CATEGORIES = [
  { value: 'dress', label: 'Dress' },
  { value: 'veil', label: 'Veil' },
  { value: 'jewellery', label: 'Jewellery' },
  { value: 'headpiece', label: 'Headpiece' },
];

const CUSTOMERS = [
  { value: 'c1', label: 'Amara Okafor', description: '07700 900123' },
  { value: 'c2', label: 'Beatriz Lima', description: 'beatriz@example.com' },
  { value: 'c3', label: 'Chloé Martin', description: '07700 900456' },
  { value: 'c4', label: 'Devi Raman', description: 'devi@example.com' },
  { value: 'c5', label: 'Elena Rossi', description: '07700 900789', disabled: true },
];

const demoSchema = z.object({
  name: z.string().trim().min(2, 'Enter the customer’s full name.'),
  email: z.email('Enter an email like name@example.com.'),
  category: z.string().min(1, 'Choose a category.'),
  terms: z.literal(true, { error: 'Accept the rental terms to continue.' }),
});
type DemoForm = z.infer<typeof demoSchema>;

function HookFormDemo() {
  const { toast } = useToast();
  const { register, handleSubmit, formState } = useForm<DemoForm>({ resolver: zodResolver(demoSchema), mode: 'onTouched' });
  const { errors, isSubmitting } = formState;
  return (
    <form
      noValidate
      onSubmit={handleSubmit(async () => {
        await new Promise((r) => setTimeout(r, 600));
        toast({ title: 'Form is valid', tone: 'success' });
      })}
      className="grid max-w-xl gap-4 rounded-lg border border-line bg-surface p-5"
    >
      <FormField label="Full name" required error={errors.name?.message}>
        <Input autoComplete="name" {...register('name')} />
      </FormField>
      <FormField label="Email" required error={errors.email?.message} hint="We send the receipt here.">
        <Input type="email" autoComplete="email" leftIcon={<Mail />} {...register('email')} />
      </FormField>
      <FormField label="Category" required error={errors.category?.message}>
        <Select placeholder="Choose…" options={CATEGORIES} defaultValue="" {...register('category')} />
      </FormField>
      <Checkbox label="The customer accepts the rental terms" error={errors.terms?.message} {...register('terms')} />
      <div>
        <Button type="submit" loading={isSubmitting} loadingText="Checking">Validate</Button>
      </div>
    </form>
  );
}

export function Forms() {
  const [customer, setCustomer] = useState<string | null>('c2');
  const [mode, setMode] = useState<'rent' | 'sale'>('rent');
  const [emailOn, setEmailOn] = useState(true);
  const [copies, setCopies] = useState(2);
  const [scan, setScan] = useState<ScanStatus | null>(null);
  const [scanLoading, setScanLoading] = useState(false);

  function onScan(code: string) {
    setScan(null);
    setScanLoading(true);
    window.setTimeout(() => {
      setScanLoading(false);
      setScan(code.startsWith('TBV') ? { tone: 'success', message: `Added ${code}: Ivory lace mermaid` } : { tone: 'error', message: `Unknown barcode ${code}` });
    }, 500);
  }

  return (
    <Section id="forms" title="Forms" intro="FormField wires the label, hint and error to any control inside it. Errors always carry an icon and text.">
      <Group title="Input">
        <SpecimenGrid>
          <Specimen label="default"><FormField label="Product name"><Input placeholder="e.g. Ivory lace mermaid" /></FormField></Specimen>
          <Specimen label="hover"><FormField label="Product name"><Input defaultValue="Pearl veil" className="border-ink" /></FormField></Specimen>
          <Specimen label="focus"><FormField label="Product name"><Input defaultValue="Pearl veil" className={forcedFocus} /></FormField></Specimen>
          <Specimen label="with icon"><FormField label="Search" hideLabel><Input type="search" placeholder="Search products" leftIcon={<Search />} /></FormField></Specimen>
          <Specimen label="disabled"><FormField label="Barcode" hint="Generated on save."><Input disabled defaultValue="TBV-000184" /></FormField></Specimen>
          <Specimen label="error"><FormField label="Price" required error="Price must be more than zero."><Input defaultValue="0" inputMode="decimal" /></FormField></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="PasswordInput and strength" note="Show/hide toggle (aria-pressed). Rules come from src/validators/password.ts and show from the start.">
        <SpecimenGrid cols="2">
          <Specimen label="current-password" className="w-full"><FormField label="Password" className="w-full"><PasswordInput autoComplete="off" defaultValue="Ivory-Lace-2026" /></FormField></Specimen>
          <Specimen label="error" className="w-full"><FormField label="Password" error="Password needs: at least 12 characters." className="w-full"><PasswordInput autoComplete="off" defaultValue="short" /></FormField></Specimen>
          <Specimen label="strength · fair" className="w-full"><PasswordStrength password="satintrain48" /></Specimen>
          <Specimen label="strength · very strong" className="w-full"><PasswordStrength password="Satin-Train-48-Ivory" /></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Textarea and Select">
        <SpecimenGrid>
          <Specimen label="textarea"><FormField label="Damage notes" className="w-full"><Textarea placeholder="Describe any marks or tears" /></FormField></Specimen>
          <Specimen label="textarea · error"><FormField label="Cancel reason" required error="Add a reason." className="w-full"><Textarea /></FormField></Specimen>
          <Specimen label="select"><FormField label="Category" className="w-full"><Select options={CATEGORIES} defaultValue="veil" /></FormField></Specimen>
          <Specimen label="select · disabled"><FormField label="Category" className="w-full"><Select options={CATEGORIES} disabled defaultValue="dress" /></FormField></Specimen>
          <Specimen label="select · error"><FormField label="Category" required error="Choose a category." className="w-full"><Select options={CATEGORIES} placeholder="Choose…" defaultValue="" /></FormField></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Combobox" note="ARIA 1.2 combobox: type to filter, arrows to move, Enter to pick, Esc to close.">
        <SpecimenGrid cols="3">
          <Specimen label="default" className="w-full"><FormField label="Customer" className="w-full"><Combobox options={CUSTOMERS} value={customer} onValueChange={setCustomer} placeholder="Search customers" /></FormField></Specimen>
          <Specimen label="loading" className="w-full"><FormField label="Customer" className="w-full"><Combobox options={[]} value={null} onValueChange={() => {}} loading placeholder="Searching" /></FormField></Specimen>
          <Specimen label="error" className="w-full"><FormField label="Customer" required error="Pick a customer for rentals." className="w-full"><Combobox options={CUSTOMERS} value={null} onValueChange={() => {}} /></FormField></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Checkbox, Switch, RadioGroup">
        <SpecimenGrid>
          <Specimen label="unchecked"><Checkbox label="Sellable" /></Specimen>
          <Specimen label="checked"><Checkbox label="Rentable" defaultChecked /></Specimen>
          <Specimen label="indeterminate"><Checkbox label="All lines" indeterminate /></Specimen>
          <Specimen label="disabled"><Checkbox label="Archived" disabled defaultChecked /></Specimen>
          <Specimen label="error"><Checkbox label="Accept terms" error="Accept the terms to check out." /></Specimen>
          <Specimen label="switch" className="w-full"><Switch label="Email receipts" checked={emailOn} onCheckedChange={setEmailOn} className="w-full" /></Specimen>
          <Specimen label="switch · disabled" className="w-full"><Switch label="SMS reminders" description="Not set up" checked={false} onCheckedChange={() => {}} disabled className="w-full" /></Specimen>
        </SpecimenGrid>
        <SpecimenGrid cols="3">
          <Specimen label="radio · default"><RadioGroup legend="Line type" options={[{ value: 'rent', label: 'Rental' }, { value: 'sale', label: 'Sale' }]} value={mode} onValueChange={setMode} /></Specimen>
          <Specimen label="radio · disabled option">
            <RadioGroup legend="Condition" value="good" onValueChange={() => {}} options={[{ value: 'good', label: 'Good' }, { value: 'damaged', label: 'Damaged', description: 'Adds a damage charge' }, { value: 'lost', label: 'Lost', disabled: true }]} />
          </Specimen>
          <Specimen label="radio · error"><RadioGroup legend="Refund method" value={undefined} onValueChange={() => {}} error="Choose how to refund." options={[{ value: 'cash', label: 'Cash' }, { value: 'card', label: 'Card' }]} /></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="Stepper" note="Numeric stepper for label copies and quantities. Arrow keys step, PageUp/PageDown step by 10.">
        <SpecimenGrid>
          <Specimen label="default"><Stepper label="Copies" value={copies} onValueChange={setCopies} min={1} max={99} /></Specimen>
          <Specimen label="at minimum"><Stepper label="Quantity" value={1} onValueChange={() => {}} min={1} /></Specimen>
          <Specimen label="disabled"><Stepper label="Quantity" value={3} onValueChange={() => {}} disabled /></Specimen>
          <Specimen label="POS size"><Stepper label="Quantity" value={copies} onValueChange={setCopies} min={1} size="lg" /></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="BarcodeInput" note="Keyboard-wedge capture: Enter submits. Try TBV-0001 (found) or anything else (unknown). On the POS, keepFocus also refocuses after dialogs close.">
        <SpecimenGrid cols="2">
          <Specimen label="interactive" className="w-full"><BarcodeInput onScan={onScan} status={scan} loading={scanLoading} className="w-full" /></Specimen>
          <Specimen label="loading" className="w-full"><BarcodeInput onScan={() => {}} loading className="w-full" label="Scan (loading)" /></Specimen>
          <Specimen label="success" className="w-full"><BarcodeInput onScan={() => {}} status={{ tone: 'success', message: 'Added TBV-0001: Ivory lace mermaid' }} className="w-full" label="Scan (success)" /></Specimen>
          <Specimen label="error" className="w-full"><BarcodeInput onScan={() => {}} status={{ tone: 'error', message: 'Unknown barcode 4006381333931' }} className="w-full" label="Scan (error)" /></Specimen>
          <Specimen label="disabled" className="w-full"><BarcodeInput onScan={() => {}} disabled className="w-full" label="Scan (offline)" placeholder="Scanning is off while offline" /></Specimen>
        </SpecimenGrid>
      </Group>

      <Group title="react-hook-form + zod" note="zodResolver feeds FormField errors. Submit empty to see every error state.">
        <HookFormDemo />
      </Group>
    </Section>
  );
}
