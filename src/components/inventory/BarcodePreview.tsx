'use client';

import { forwardRef } from 'react';
import Barcode from 'react-barcode';
import { cn } from '@/lib/cn';
import { BARCODE_PATTERN } from '@/validators/product';

export interface BarcodePreviewProps {
  value: string;
  /** Bar height in px before scaling. The SVG scales to its box width. */
  height?: number;
  /** Print the code under the bars. */
  showText?: boolean;
  fontSize?: number;
  className?: string;
  /** Accessible name; defaults to "Barcode <value>". */
  label?: string;
  /** `width`: as wide as the box, natural height. `box`: fit inside the box (labels). */
  fit?: 'width' | 'box';
}

/**
 * CODE128 barcode as an SVG (react-barcode). The SVG has a viewBox, so it scales to the
 * width of its box: labels size it in mm. Black on white for scanners, from react-barcode's
 * defaults (no colour literals here). Lazy-load it: JsBarcode is heavy (LazyBarcodePreview).
 */
export const BarcodePreview = forwardRef<HTMLDivElement, BarcodePreviewProps>(function BarcodePreview({ value, height = 60, showText = true, fontSize = 16, className, label, fit = 'width' }, ref) {
  // Saved barcodes are upper-case; preview what will be saved while the person types.
  const code = value.trim().toUpperCase();
  const valid = BARCODE_PATTERN.test(code);
  return (
    <div ref={ref} role="img" aria-label={label ?? (valid ? `Barcode ${code}` : 'No barcode yet')} className={cn('flex items-center justify-center', fit === 'width' ? '[&_svg]:h-auto [&_svg]:max-w-full' : '[&_svg]:size-full', className)}>
      {valid ? (
        <Barcode value={code} format="CODE128" renderer="svg" height={height} width={2} margin={0} displayValue={showText} fontSize={fontSize} textMargin={2} font="ui-monospace, monospace" />
      ) : (
        <span className="text-sm text-fg-subtle">{code ? 'Use 4 to 48 letters, digits, dots or dashes.' : 'The barcode appears here.'}</span>
      )}
    </div>
  );
});
