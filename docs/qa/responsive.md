# Responsive audit (Phase 10)

Production build, mock mode, Chromium, 2026-11-14.

**Result: green.** 83 screen × size checks pass; four layout problems were found and fixed.

## Sizes
| Area | Sizes | Screens |
|---|---|---|
| Admin | 1440×900, 1024×768, 768×1024 | AD-01 … AD-13 (16) |
| POS | 1280×800, 1024×768 landscape | P-01, P-05, P-06, P-07 (+ invoice), P-12, P-13, P-14 (8) |
| Kiosk | 1024×768, 768×1024 | K-01, K-02, K-03, K-06 (4) |
| Auth | 375×812 | A-01 … A-06, S-01 (7) |
| System pages | 375×812, 1440×900 | 404, offline, maintenance |

## What is checked (`e2e/audit/responsive.spec.ts`)
After each screen loads:
1. **No horizontal page scroll** (`scrollWidth ≤ innerWidth`).
2. **No control off the side of the screen**: buttons, links, fields, tabs. Content inside a scrolling region (a table in `overflow-x-auto`, the kiosk chip row) is allowed; it can be scrolled to.
3. **No control clipped by a parent** (`overflow: hidden`): partly visible = bug, fully hidden = a deliberate collapse.
4. **No truncated label**: the visible text of a button, link or tab must sit inside its box (measured with DOM ranges; `sr-only` text and deliberate `truncate`/ellipsis are ignored).
5. **Every button and link reachable**: scrolled into view, it is the topmost element at its centre (not under a sticky bar, footer or another layer).
6. **Bars fit**: no header, nav or footer scrolls sideways (a scrolling bar hides its last items with no cue; a data table in its own scroller is fine).

A screenshot of each is saved to `e2e/.reports/shots/`; the 375 px, 768 px and POS 1024 px sets were also reviewed by eye.

## Findings and fixes
| Finding | Where | Fix |
|---|---|---|
| "Sign in as someone else" ran out of its button (icon over the border, label cut) at every width: two large buttons side by side don't fit the auth card | S-01 Access denied | buttons stacked full width; the home action is a link (D-110) |
| Dense tables wrapped every cell at 768 and 1024 px: dates on five lines, 130 px rows (target 36–40 px), the Payment badge cut at the right edge | bookings, customers, orders, inventory, staff, reports, dashboard tables | cells stay on one line; free-text columns (item and product names, email descriptions) opt into wrapping; a narrow screen scrolls the table sideways in its own container (D-219) |
| Two clear (×) buttons in search fields | every DataTable / FilterBar search | the browser's own clear button is hidden; ours stays |
| At 1024 px the POS top bar scrolled **Customers** out of sight (nav needed 655 px of 527) and the shortcut footer cut off "All shortcuts" | every POS screen | the wordmark and the "Held carts" label show from 1280 px (Register is home; the held count and its name for screen readers stay), nav padding 12 px below 1280, footer gap 12 px below 1280. Found by check 6, added after a screenshot review |

## Notes
- Admin at 768 px uses the collapsed sidebar (menu button) as designed in Phase 2a.
- POS at 1024×768 keeps all three register columns and all five top-bar screens; the checkout footer (Complete / F4) stays visible and reachable.
- Kiosk portrait (768×1024) shows two catalogue columns; touch targets stay 56 px (D-173).
- Not covered by this audit: real-device rotation, iPad Safari's dynamic toolbar, and printing (the invoice print layouts were checked in Phase 9 at A4 and 80 mm).

## Re-run
`npx playwright test e2e/audit/responsive.spec.ts` (part of `npm run audit`). Problems per screen and size: `e2e/.reports/responsive-*.json`.
