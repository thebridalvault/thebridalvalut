'use client';

import { MonitorSmartphone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { API_MODE } from '@/services';

/**
 * Mock mode only (D-181): pairs this browser as a demo kiosk by setting the device cookie the
 * proxy looks for. Real pairing (K-01, a code from Admin › Kiosk devices) isn't built yet.
 */
export function DemoPairButton() {
  if (API_MODE !== 'mock') return null;
  return (
    <Button
      variant="dark"
      size="xl"
      leftIcon={<MonitorSmartphone className="size-5" />}
      className="self-start"
      onClick={() => {
        document.cookie = `tbv_device=mock-demo-kiosk; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
        // A full load, so the proxy sees the new cookie.
        window.location.assign(new URL('/kiosk', window.location.origin));
      }}
    >
      Use as a demo kiosk (mock mode)
    </Button>
  );
}
