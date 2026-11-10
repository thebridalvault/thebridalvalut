'use client';

import { lazyComponent } from '@/components/lazy';

/*
 * The booking action dialogs, each its own chunk (D-94). The booking page preloads one when
 * its button is hovered or focused, so it opens on the first frame.
 */
export const PickupDialog = lazyComponent(() => import('./PickupDialog').then((m) => m.PickupDialog));
export const ReturnDialog = lazyComponent(() => import('./ReturnDialog').then((m) => m.ReturnDialog));
export const ExtendDialog = lazyComponent(() => import('./ExtendDialog').then((m) => m.ExtendDialog));
export const CancelDialog = lazyComponent(() => import('./ActionDialogs').then((m) => m.CancelDialog));
export const CompleteDialog = lazyComponent(() => import('./ActionDialogs').then((m) => m.CompleteDialog));
export const PaymentDialog = lazyComponent(() => import('./ActionDialogs').then((m) => m.PaymentDialog));
export const RefundDialog = lazyComponent(() => import('./ActionDialogs').then((m) => m.RefundDialog));
