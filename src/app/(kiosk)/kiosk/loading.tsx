import { Brand } from '@/components/shells/Brand';

/* Kiosk route loading: calm, just the wordmark, in the surrounding colours (black attract or white browse). */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex min-h-dvh items-center justify-center">
      <Brand size="xl" />
    </div>
  );
}
