# The Bridal Vault

POS, inventory and rental system for a bridal boutique that **rents and sells** dresses and ornaments. It has three areas: Admin dashboard (`/admin`), Staff POS (`/pos`) and a read-only client Kiosk (`/kiosk`).

Stack: Next.js App Router, React, TypeScript, Tailwind, Zustand, MongoDB/Mongoose, NextAuth (Admin, Staff), Zod, Resend/Nodemailer, jsPDF, react-barcode, USB keyboard-wedge scanner.

## Read before building
| When you work on… | Read |
|---|---|
| Any endpoint, API client, mock, or role check | `docs/01-analysis/api-contract.md` |
| Bookings, availability, pickup, return, extend, cancel | `docs/01-analysis/booking-state-machine.md` (incl. §7 edge cases) |
| Models or validators | `docs/01-analysis/schema-gaps.md` |
| A screen or route | `docs/01-analysis/screen-inventory.md` (routes + middleware in §0) |
| Business rules not yet decided | `docs/01-analysis/open-questions.md`: use the listed default |
| Colours / motion | `docs/design/colour-system.md`, `docs/design/motion-system.md` (FINAL, never change values) |

Current status: `docs/PROGRESS.md` (short). Decisions: `docs/DECISIONS.md` (one-line index). Full detail is in `docs/archive/` (`progress-full.md`, `decisions-full.md`): **grep by phase heading or decision ID, never read them whole.**

## Hard rules
- **Never double-book.** A rental blocks `[startDate, endDate + bufferDays]`. Overlap: `existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom`. Only `reserved`, `picked_up` and `returned` block. Checkout re-checks inside a Mongo transaction. Nobody can override a conflict.
- Money is **integer minor units**. Dates are **whole UTC days**. "Today" comes from the store timezone (`toStoreDay()`).
- Client components **never import `src/models`** (Mongoose). Use `z.infer` types from `src/validators` and constants from `src/lib`.
- Screens call the typed client `api` from `src/services/` (mocks in `src/services/mock/`), never `fetch` directly (`NEXT_PUBLIC_API_MODE=mock|live`, D-70).
- Currency, tax, payment methods, deposit, late fee and buffer come from StoreSettings. Never hard-code them.
- Snapshot price, deposit and buffer on booking lines. Payments are append-only. Audit the actions listed in api-contract §1.
- Money-moving POSTs need an `Idempotency-Key`.

## Performance rules
- Load data with `useQuery` / `usePagedList` (SWR cache, D-91); after a write, `invalidate('<prefix>')`. Never set loading state by hand in effects.
- Keep rows on screen while the next page loads (`tableState` / `refreshing`); skeletons only on a first load.
- Code-split heavy or rarely opened UI with `lazyComponent` from `src/components/lazy.tsx` (not `next/dynamic`, D-94) and `preload()` it alongside its data or on intent.
- Every new route gets a `loading.tsx` that mirrors its layout (D-96). New admin routes add their first query to `src/components/admin/prefetch.ts`.

## UI rules
- Colours: semantic Tailwind names from `src/styles/tokens.css` only. **No raw hex in components.** Palette: white, black, wild cherry. Cherry on black is 3.5:1, so it's for large text or UI only, never body text.
- Motion: Framer Motion only, using presets from `src/lib/motion.ts`. Honour `useReducedMotion()` (transforms become opacity or instant). On the POS, motion must never delay input.
- Buttons: use `src/components/ui/Button.tsx` (`ButtonLink` from the same file for navigation, D-110). Extend it through variants, never fork it.
- Kiosk: elegant and calm, touch targets ≥ 48 px, large imagery, serif display headings.
- POS: dense and high-contrast, keyboard- and scanner-first, controls ≥ 40 px. The scan field refocuses after dialogs close. Shortcuts: F2 search, F4 checkout, Esc back to scan.
- Admin: dense tables (36–40 px rows), sans UI with tabular numbers.
- Accessibility: WCAG 2.2 AA, visible focus ring, never colour alone for status, `aria-live` for scan results and totals. Every screen designs empty, loading, error, conflict and offline states.

## Working rules
- Don't invent requirements. If something is ambiguous, pick a default, record it (full row in `docs/archive/decisions-full.md`, one line in `docs/DECISIONS.md`) and continue.
- At the end of each phase, update `docs/PROGRESS.md` (≤ 10 lines per phase + the open items) and append the full log to `docs/archive/progress-full.md`.

## Known gap
The Phase 1 code (`src/models`, `src/lib/{constants,dates,availability}.ts`, the customer and booking validators) and `docs/design/motion-system.md` were **not in the repo** as of 2026-11-09. Before building against them, check that they exist and run the checklist in `schema-gaps.md` §6. (`tokens.css`, `motion.ts`, `MotionProvider`, `Button.tsx`, `tailwind.config.ts` and `colour-system.md` landed in Phase 2a. `src/validators/product.ts` was written from the contract in Phase 3, D-99; see schema-gaps §7. `src/validators/booking.ts` and `customer.ts` were written from it in Phase 5, D-120 and D-125, and extended in Phase 7 (booking actions, customer updates; schema-gaps §8): reconcile all three with the Phase 1 files if they land. Phase 8 added `src/validators/kiosk.ts`, product `tags`/`featured` and `StoreSettings.kiosk`; see schema-gaps §9.)
