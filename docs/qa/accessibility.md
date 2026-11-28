# Accessibility (Phase 10)

Target: WCAG 2.2 AA (CLAUDE.md). Production build, mock mode, Chromium, 2026-11-14.

**Result: green, with two documented exceptions** (kiosk zoom lock; a manual VoiceOver pass still to do on real hardware).

## 1. axe on every route
`e2e/audit/a11y.spec.ts` runs axe-core 4.14 (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice`) on all 37 routed screens in `e2e/support.ts` `ROUTES`, signed in as the right role. Serious or critical findings fail the test.

| | Before | After |
|---|---|---|
| Serious / critical | 0 (37 routes) | **0** |
| Moderate | 9 on 8 routes | **4** (kiosk only, exception below) |

Fixed:
| Rule (impact) | Where | Fix |
|---|---|---|
| `heading-order` (moderate) | AD-01 and every screen with cards | `CardHeader` titles are `h2` (they sit right under the page `h1`), not `h3` |
| `page-has-heading-one` (moderate) | P-01 register (known issue since Phase 5) | visually hidden `<h1>Register</h1>` in the page |
| `page-has-heading-one` (moderate) | S-02 404 | rebuilt on `SystemPage` with an `h1` (D-214) |
| `page-has-heading-one` (moderate) | `/offline`, `/maintenance` | new pages, `h1` from `SystemPage` |

Exception: **`meta-viewport` (moderate) on K-01, K-02, K-03, K-06**: the kiosk sets `maximum-scale=1, user-scalable=no` on purpose (D-180, D-222): a shared single-purpose tablet where a pinch zoom strands the next customer, with large type, 56 px touch targets (D-173) and its own pinch zoom on product photos. Admin, POS and auth screens allow zoom.

Email bodies (AD-13) render in sandboxed iframes axe can't enter; the page around them is checked, and the email HTML was axe-checked in Phase 9.

Lighthouse accessibility: admin dashboard 100, inventory 100, kiosk catalogue 95 (the same viewport exception).

## 2. Keyboard-only completion of the three core flows
`e2e/flows/*` drive each flow with **no mouse at all**: only Tab / Shift+Tab, arrows, Enter, F-keys, typing and scanner bursts. A helper (`tabTo`) presses Tab until the target has focus and fails if it can't be reached, so a missing focus stop fails the test.

| Flow | Path | Result |
|---|---|---|
| Rental checkout (P-01, P-03) | scan with nothing focused → F4 opens dates → Tab into the grid, arrows + Enter pick 3 days → Tab to "Use these dates" → focus back on scan → F3, type phone, ArrowDown + Enter → F4 completes → "New sale" focused → a scan starts the next sale | ✅ |
| Return (P-06 → P-07 → P-09) | Tab to search, type booking number → Tab to the row, Enter opens it → Tab to Mark returned, Enter → condition radio (Good preselected) → Tab to Confirm return, Enter → In cleaning, history shows Returned | ✅ |
| Add product (AD-03) | Tab to Name, SKU, Category (type-ahead on the select), Rental price → Tab to Add product, Enter → product page → Shift+Tab to the Inventory link, Enter → Tab to Search, type SKU → the row | ✅ |
| Also | missing fields focus the first one; duplicate barcode lands on the barcode field; lost checkout race keeps the cart | ✅ |

Stable: 21/21 over three repeats, and in every full-suite run.

Found and fixed on the way: shortcuts and typing were swallowed while a dialog faded out (≈150 ms), and the scan field's refocus could take focus back from the customer field (D-220).

## 3. Screen reader: login and POS
`e2e/audit/screen-reader.spec.ts` asserts on the accessibility tree (what a screen reader reads) and on the text of each live region. The trees are saved to `e2e/.reports/aria-*.yml`.

| Screen | Checked | Result |
|---|---|---|
| A-01 Login | `main` landmark; `h1` "Sign in"; fields named Email / Password; Show password, Sign in, Forgot password? named | ✅ |
| | Tab order: Email → Password → Show password → Forgot password? → Sign in | ✅ |
| | Empty submit: focus to Email, `aria-invalid`, error read as its description | ✅ |
| | Wrong password: alert "We couldn’t sign you in…" announced **and focused**; no hint which part was wrong | ✅ |
| | Offline: alert "No connection" | ✅ after fix (D-223) |
| P-01 Register | one `h1` "Register" (visually hidden), `main`, navigation; Cart and Customer section headings | ✅ after fix |
| | Scan field named "Scan a tag, or search by name or SKU", described by its status line (`aria-live="assertive"`) | ✅ |
| | Scan → "Added Temple Jhumkas, Antique Gold as a rental." announced; line controls named for the item ("Remove Temple Jhumkas…", "Quantity of …") | ✅ |
| | Unknown barcode → "Error: Unknown barcode TBV9999999." | ✅ |
| | Cart count "1 line · 1 item" and "Total ₹2,200.00" are polite live regions | ✅ |
| | Shortcuts exposed with `aria-keyshortcuts` (F4 on Complete) | ✅ |

**Exception (manual pass outstanding):** a person should run VoiceOver (macOS Safari) and NVDA (Windows Chrome) over login, a scan, a rental checkout and a return before go-live. The automated checks prove what is exposed; they can't judge verbosity or timing (e.g. whether "Added …" and the total announcement overlap on a fast scanner). Script: the three flows in §2.

## 4. Other checks
- Visible focus ring on every control (`focusRing` / `focus-visible:outline-focus`); `outline-none` only on dialog containers and on a KPI link whose card draws the ring with `focus-within`.
- No positive `tabIndex` anywhere; the date grid and steppers use roving tabindex.
- Status never by colour alone: calendar legend repeats every cue in words and patterns (`DateRangePicker.test.tsx`), status pills carry an icon and a word.
- Contrast: `npm run check:contrast` (Phase 2a) unchanged; cherry stays off body text.
- Reduced motion: see [motion-audit.md](motion-audit.md).
