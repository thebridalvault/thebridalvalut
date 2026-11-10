/*
 * Label stock for AD-05 (OQ-32, D-112). Sizes in millimetres; the labels page renders them
 * with CSS mm units and an @page rule, so the browser's print dialog prints them true to size.
 */
export interface LabelLayout {
  id: 'a4-24' | 'roll-50x25';
  name: string;
  detail: string;
  page: { w: number; h: number };
  cols: number;
  rows: number;
  label: { w: number; h: number };
  /** Offset of the first label from the page's top-left corner. */
  margin: { top: number; left: number };
  /** Space inside each label edge, so nothing is cut off. */
  padding: number;
}

export const LABEL_LAYOUTS: LabelLayout[] = [
  {
    id: 'a4-24',
    name: 'A4 sheet, 24 labels',
    detail: '3 × 8 labels, 70 × 37 mm each',
    page: { w: 210, h: 297 },
    cols: 3,
    rows: 8,
    label: { w: 70, h: 37 },
    margin: { top: 0.5, left: 0 },
    padding: 3,
  },
  {
    id: 'roll-50x25',
    name: '50 × 25 mm roll',
    detail: 'One label per page, for a label printer',
    page: { w: 50, h: 25 },
    cols: 1,
    rows: 1,
    label: { w: 50, h: 25 },
    margin: { top: 0, left: 0 },
    padding: 1.5,
  },
];

export const perPage = (l: LabelLayout) => l.cols * l.rows;

/**
 * Lays labels out on pages. `skip` leaves that many positions empty on the first page, for a
 * part-used sheet. Empty slots are null.
 */
export function paginateLabels<T>(labels: T[], layout: LabelLayout, skip = 0): (T | null)[][] {
  const n = perPage(layout);
  const offset = Math.min(Math.max(0, skip), n - 1);
  const slots: (T | null)[] = [...Array<null>(offset).fill(null), ...labels];
  const pages: (T | null)[][] = [];
  for (let i = 0; i < slots.length; i += n) pages.push(slots.slice(i, i + n));
  return pages;
}
