'use client';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { POS_SHORTCUTS } from './shortcuts';

/** F1 cheat sheet (OQ-27, D-132). */
export function ShortcutsModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" description="The scanner works at any time. Shortcuts use function keys, so a scan never triggers one." footer={<Button variant="dark" onClick={() => onOpenChange(false)}>Close</Button>}>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">POS keyboard shortcuts</caption>
        <thead className="text-xs text-fg-secondary">
          <tr>
            <th scope="col" className="pb-2 font-medium">Key</th>
            <th scope="col" className="pb-2 font-medium">Does</th>
          </tr>
        </thead>
        <tbody>
          {POS_SHORTCUTS.map((s) => (
            <tr key={s.keys} className="border-t border-line">
              <td className="py-2 pr-4">
                <kbd className="rounded-sm border border-line-strong bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">{s.keys}</kbd>
              </td>
              <td className="py-2 text-fg">{s.label}</td>
            </tr>
          ))}
          <tr className="border-t border-line">
            <td className="py-2 pr-4">
              <kbd className="rounded-sm border border-line-strong bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">↓ ↑</kbd>
            </td>
            <td className="py-2 text-fg">Move through search results (Enter adds)</td>
          </tr>
          <tr className="border-t border-line">
            <td className="py-2 pr-4">
              <kbd className="rounded-sm border border-line-strong bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">Enter</kbd>
            </td>
            <td className="py-2 text-fg">In the search field: add the exact SKU or barcode, or the only match</td>
          </tr>
        </tbody>
      </table>
    </Modal>
  );
}
