'use client';

import { useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';

/** A read-only link with a Copy button (falls back to selecting the text). */
export function CopyLink({ label, url }: { label: string; url: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      ref.current?.select(); // clipboard blocked: let the person copy it
    }
  }

  return (
    <FormField label={label} hint="Works once. Share it only with this person.">
      <div className="flex gap-2">
        <Input ref={ref} readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="text-sm" />
        <Button variant="dark" leftIcon={<Copy className="size-4" />} success={copied} successText="Copied" onClick={copy} className="shrink-0">
          Copy link
        </Button>
      </div>
      <span className="sr-only" aria-live="polite">
        {copied ? 'Link copied' : ''}
      </span>
    </FormField>
  );
}
