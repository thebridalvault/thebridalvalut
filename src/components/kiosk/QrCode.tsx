import { encode } from 'uqr';
import { cn } from '@/lib/cn';

/**
 * A QR code as SVG (D-179, `uqr`): one path of ink modules on the surface colour, with the
 * standard quiet zone, so it scans from a phone or the POS scanner. Medium error correction.
 */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { data, size } = encode(value, { ecc: 'M', border: 4 });
  let d = '';
  data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`;
    })
  );
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={cn('bg-surface', className)}>
      <path d={d} className="fill-ink" />
    </svg>
  );
}
