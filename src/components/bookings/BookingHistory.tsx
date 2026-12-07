'use client';

import { useStore } from '@/components/settings/StoreProvider';
import { PAYMENT_KIND_LABEL } from '@/components/admin/DetailParts';
import { CANCEL_REASON_LABEL, DEPOSIT_OFFSET_METHOD, RETURN_CONDITION_LABEL, type CancelReason, type ReturnCondition } from '@/lib/booking-constants';
import { NOTIFICATION_TYPE_LABEL, type NotificationType } from '@/lib/notifications/constants';
import type { AuditDTO, PaymentKind } from '@/services';

type Detail = Record<string, unknown> | undefined;

/** One line per audit entry, in words (api-contract §1: who did what and when). */
function describe(a: AuditDTO, money: (n: number) => string, day: (d: string) => string): { title: string; detail?: string } {
  const after = a.after as Detail;
  const before = a.before as Detail;
  switch (a.action) {
    case 'booking.create':
      return { title: 'Booked' };
    case 'booking.pickup':
      return { title: 'Picked up', detail: a.reason };
    case 'booking.return': {
      const lines = (after?.lines as { condition: ReturnCondition }[] | number[] | undefined) ?? [];
      const conditions = lines.map((l) => (typeof l === 'number' ? null : RETURN_CONDITION_LABEL[l.condition])).filter(Boolean);
      const bits = [after?.status === 'returned' ? 'Everything back' : `${lines.length} ${lines.length === 1 ? 'item' : 'items'} back`, conditions.length ? conditions.join(', ').toLowerCase() : null, typeof after?.lateFees === 'number' && after.lateFees > 0 ? `late fee ${money(after.lateFees)}` : null, typeof after?.damageCharges === 'number' && after.damageCharges > 0 ? `charges ${money(after.damageCharges)}` : null];
      return { title: after?.status === 'returned' ? 'Returned' : 'Partly returned', detail: [bits.filter(Boolean).join(' · '), a.reason].filter(Boolean).join('. ') };
    }
    case 'booking.complete':
      return { title: a.actor.type === 'system' ? 'Cleaning finished' : 'Marked cleaned', detail: a.reason };
    case 'booking.cancel': {
      const [code, ...note] = (a.reason ?? '').split(': ');
      return { title: 'Cancelled', detail: [CANCEL_REASON_LABEL[code as CancelReason] ?? code, note.join(': ')].filter(Boolean).join(': ') };
    }
    case 'booking.extend':
      return { title: 'Extended', detail: `${typeof before?.endDate === 'string' ? day(before.endDate) : ''} → ${typeof after?.endDate === 'string' ? day(after.endDate) : ''}${typeof after?.fee === 'number' && after.fee > 0 ? ` · fee ${money(after.fee)}` : ''}${a.reason ? `. ${a.reason}` : ''}` };
    case 'booking.notes':
      return { title: 'Notes edited' };
    case 'payment':
    case 'refund':
    case 'deposit.refund': {
      const kind = after?.kind as PaymentKind | undefined;
      const amount = typeof after?.amount === 'number' ? money(after.amount) : '';
      const offset = after?.method === DEPOSIT_OFFSET_METHOD;
      const what = kind ? PAYMENT_KIND_LABEL[kind] : 'Payment';
      return { title: offset ? (kind === 'deposit_refund' ? `Kept ${amount} from the deposit` : `${what} ${amount} paid from the deposit`) : `${what} ${amount}`, detail: offset ? undefined : [String(after?.method ?? ''), a.reason].filter(Boolean).join(' · ') };
    }
    // Customer WhatsApp (docs/whatsapp): the bill went out, or staff resent a message.
    case 'notification.bill_sent': {
      const last4 = after?.phoneLast4;
      return { title: 'Bill sent on WhatsApp', detail: typeof last4 === 'string' ? `To the number ending ${last4}` : undefined };
    }
    case 'notification.resend': {
      const type = after?.type;
      return { title: 'WhatsApp message resent', detail: typeof type === 'string' && type in NOTIFICATION_TYPE_LABEL ? NOTIFICATION_TYPE_LABEL[type as NotificationType] : undefined };
    }
    default:
      return { title: a.action, detail: a.reason };
  }
}

/** The status timeline of a booking: who did what and when, oldest first. */
export function BookingHistory({ entries }: { entries: AuditDTO[] }) {
  const { money, day, instant } = useStore();
  if (entries.length === 0) return <p className="text-sm text-fg-subtle">Nothing recorded yet.</p>;
  return (
    <ol className="relative flex flex-col gap-4 border-l border-line pl-5">
      {entries.map((a, i) => {
        const { title, detail } = describe(a, money, (d) => day(d));
        const status = a.action.startsWith('booking.') && a.action !== 'booking.notes';
        return (
          <li key={i} className="relative text-sm">
            <span aria-hidden="true" className={status ? 'absolute -left-[1.6rem] top-1 size-3 rounded-full border-2 border-surface bg-ink' : 'absolute -left-[1.45rem] top-1.5 size-2 rounded-full bg-line-strong'} />
            <p className="font-medium text-fg">{title}</p>
            {detail && <p className="text-fg-secondary">{detail}</p>}
            <p className="text-xs text-fg-subtle">
              <time dateTime={a.at}>{instant(a.at)}</time> · {a.actor.name}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
