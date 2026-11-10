import { invalidate, setQueryData } from '@/hooks/useQuery';
import type { CustomerProfile } from '@/services';

export const customerKey = (id: string) => `customer:${id}`;

/** After a profile change: cache the fresh profile, refresh lists and bookings that show the customer. */
export function afterCustomerChange(p: CustomerProfile) {
  void setQueryData(customerKey(p.customer.id), p);
  for (const prefix of ['customers', `customer-duplicates:${p.customer.id}`, 'bookings', 'booking:']) void invalidate(prefix);
}
