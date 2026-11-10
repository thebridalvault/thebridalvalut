import { RegisterSkeleton } from '@/components/pos/RegisterSkeleton';

/* POS route loading: the register's three columns. No motion beyond the skeleton pulse, so it never delays input. */
export default function Loading() {
  return <RegisterSkeleton />;
}
