/**
 * A modal dialog or drawer is open. One that is closing (Radix sets data-state="closed" while it
 * fades out) doesn't count: keys and shortcuts work again at once, so motion never holds up input
 * on the POS (CLAUDE.md).
 */
export function isDialogOpen(): boolean {
  return document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])') !== null;
}
