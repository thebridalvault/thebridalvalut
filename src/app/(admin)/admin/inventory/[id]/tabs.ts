/* Plain module (no 'use client') so the server page can read it. */
export const PRODUCT_TABS = ['overview', 'availability', 'history', 'barcode'] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];
