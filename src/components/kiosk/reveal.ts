/*
 * The catalogue's staggered reveal plays once per customer: on the first catalogue load after the
 * attract screen, not when coming back from a product or loading more. The idle reset re-arms it.
 */
let played = false;

export const revealPending = () => !played;
export const markRevealed = () => {
  played = true;
};
export const resetReveal = () => {
  played = false;
};
