# The Bridal Vault

POS, inventory and rental system for a bridal boutique that **rents and sells** dresses and ornaments. It has three areas: Admin dashboard (`/admin`), Staff POS (`/pos`) and a read-only client Kiosk (`/kiosk`).

Stack: Next.js App Router, React, TypeScript, Tailwind, Zustand, MongoDB Atlas/Mongoose, Auth.js v5 + bcrypt (D-368; Admin, Staff; password only, no TOTP; first sign-in must change the password, D-343), Zod, Resend, Cloudinary (signed direct uploads, D-378), `@react-pdf/renderer` for server PDFs, Vercel, react-barcode, USB keyboard-wedge scanner (D-230–D-240).

## Read before building
| When you work on… | Read |
|---|---|
| Any endpoint, API client, or role check | `docs/backend/api-contract.md` (callers: `docs/backend/frontend-inventory.md`) |
| Permissions, roles, auth, first-sign-in password change, step-up, sessions, CSRF, headers | `docs/backend/permissions.md`, `docs/backend/security.md` (B1) |
| Bookings, availability, pickup, return, extend, cancel | `docs/backend/booking-state-machine.md` (incl. §6 edge cases) |
| Models or validators | `docs/backend/data-model.md` |
| A screen or route | `docs/01-analysis/screen-inventory.md` (routes + middleware in §0) |
| Business rules not yet decided | `docs/01-analysis/open-questions.md` (business) and `docs/backend/open-questions.md` (platform): use the listed default |
| Colours / motion | `docs/design/colour-system.md`, `docs/design/motion-system.md` (FINAL, never change values) |
| Connecting the backend (handlers, Auth.js, uploads, switching services live) | `docs/backend/` (phases B0–B8 in `docs/PROGRESS.md`; UI gaps in `docs/backend/gaps.md`); `docs/handoff/backend-integration.md` §5, §7 still apply |
| Release checks (states, a11y, motion, responsive, performance) | `docs/qa/README.md`; re-run `npm run e2e`, `npm run audit` (real backend: in-memory DB + `next dev`, D-371) |
| Customer WhatsApp messages (outbox, templates, consent, webhook, reminders) | `docs/whatsapp/plan.md`, `templates.md`, `setup-guide.md`; amounts only from `src/lib/billing.ts` |
| Deploying, going live | `docs/backend/deployment.md`, `docs/backend/go-live.md` |
| Logs, alerts, Atlas, backups, key rotation, incidents, ASVS (B8) | `docs/backend/monitoring.md`, `database-hardening.md`, `key-rotation.md`, `runbooks.md`, `asvs-review.md` |

Current status: `docs/PROGRESS.md` (short). Decisions: `docs/DECISIONS.md` (one-line index). Full detail is in `docs/archive/` (`progress-full.md`, `decisions-full.md`): **grep by phase heading or decision ID, never read them whole.**

## Hard rules
- **Never double-book.** A rental blocks `[startDate, endDate + bufferDays]`. Overlap: `existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom`. Only `reserved`, `picked_up` and `returned` block. Checkout re-checks inside a Mongo transaction. Nobody can override a conflict.
- Money is **integer minor units**. Dates are **whole UTC days**. "Today" comes from the store timezone (`toStoreDay()`).
- Client components **never import `src/models`** (Mongoose). Use `z.infer` types from `src/validators` and constants from `src/lib`.
- Screens call the typed client `api` from `src/services/`, never `fetch` directly (D-70). There are no mocks: every service calls the route handlers (D-369); failures go through `http.ts` and `useApiError()` (D-372).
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
`docs/design/motion-system.md` is still **not in the repo** (use `src/lib/motion.ts` presets; D-221). The Phase 1 code never landed; **Phase B0 (2026-11-17) replaced it**: models in `src/models/*` (from `docs/backend/data-model.md`), shared logic in `src/lib/{constants,dates,availability}.ts` (old paths `booking-status.ts`, `day.ts` re-export them), server code in `src/server/*` (`apiRoute`, `requirePageAuth`, env, db, audit, idempotency, rate limits, crypto, `getAvailability`). Backend phases follow the owner's list in `docs/PROGRESS.md` (D-250); where a phase prompt and the frontend contract differ, the contract wins unless security is weaker (D-251). Every route is `export const X = apiRoute({ permission, auth, … }, handler)`; server tests are `*.server-test.ts` (`npm run test:server`, D-245). A new or changed route fails the generated matrix until `UPDATE_ROUTE_MATRIX=1 npm run test:server` rewrites `docs/backend/route-matrix.md` (review the diff, D-356). Server code logs through `src/server/log.ts`, never `console` (D-348). The validators written from the contract (`product`, `booking`, `customer`, `kiosk`) are the request schemas; the models follow them.
