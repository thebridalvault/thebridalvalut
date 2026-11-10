'use client';

import { lazyComponent } from '@/components/lazy';
import { Skeleton } from '@/components/ui/Skeleton';
import type { BarcodePreviewProps } from './BarcodePreview';

/* JsBarcode is a separate chunk (D-94): screens preload() it alongside their data. */
export const LazyBarcodePreview = lazyComponent<BarcodePreviewProps>(
  () => import('./BarcodePreview').then((m) => m.BarcodePreview),
  () => <Skeleton className="h-16 w-full" />
);
