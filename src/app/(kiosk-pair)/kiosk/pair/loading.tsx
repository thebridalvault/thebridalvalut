import { Brand } from '@/components/shells/Brand';

/* Pairing loads on a white surface, like the page itself. */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex min-h-dvh items-center justify-center bg-bg">
      <Brand size="xl" />
    </div>
  );
}
