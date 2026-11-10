# Progress (current state)

Short on purpose. **Per-phase detail** (what was built, screens and states, verification numbers, "service functions the backend must replace" tables): `docs/archive/progress-full.md`. Grep the phase heading or the function name; don't read the whole file.
At the end of a phase: add ≤ 10 lines under *Phases*, update *Open items*, and append the full log to the archive.

## Phases
| Phase | Status | What exists | Detail (archive heading) |
|---|---|---|---|
| 0 Analysis | ✅ 11-08 | `docs/01-analysis/*`, DECISIONS D-01–32, CLAUDE.md | "Phase 0" |
| 1 Backend models | ❌ missing | `src/models`, `lib/{constants,dates,availability}.ts` never landed; interim copies in `src/lib/day.ts`, `src/services/mock/availability.ts` | — |
| 2a Foundation | ✅ 11-08 | Tokens, 26 UI components (`src/components/ui`), 4 shells, `/dev/design-system`, contrast check + CI | "Phase 2a" (component reference table) |
| 2b Auth (mock) | ✅ 11-08 | Login, setup, invite, forgot/reset, 403, proxy, `RoleGate`, session-expired modal | "Phase 2b" (mock auth → NextAuth table) |
| 3 Inventory | ✅ 11-09 | `/admin/inventory` list/grid, new/edit form, detail tabs, labels, uploads | "Phase 3" |
| 4a Admin | ✅ 11-09 | Typed `api` + mocks, dashboard, staff, settings, reports (revenue) | "Phase 4a" |
| 4b Performance | ✅ 11-09 | SWR cache, prefetch on intent, `lazyComponent`, `loading.tsx` everywhere, React Compiler | "Phase 4b" |
| 5 POS | ✅ 11-09 | `/pos` register: scan/search, cart, live availability, dates modal, customer, checkout, confirmation, held carts, wishlist (mock) | "Phase 5" (edge-case table) |
| 6 Calendar / tx | ◐ | Rental checkout done in 5; timeline view in 7. Left: transactional handler | — |
| 7 After the sale | ✅ 11-09 | `/admin/bookings` (tabs, list/calendar/timeline), booking detail + pickup/return/extend/cancel/clean/payment/refund dialogs, `/admin/customers` + profile | "Phase 7" (edge cases, handlers table) |
| 8 Kiosk | ✅ 11-10 | Attract, catalogue (filters, sort, search, infinite grid), detail (swipe + pinch gallery, date check), wishlist drawer, code + QR handoff, idle reset, staff exit + PIN, Settings › Kiosk. Not built: K-01 pairing, AD-07 | "Phase 8" (offline table, wishlist contract) |
| 8b Kiosk → POS queue | ✅ 11-10 | Kiosk requires name + mobile and Rent/Buy per item; POS "Kiosk lists" queue (F9) first sent, first served with "asked first" warnings; Open and bill fills lines, modes, prices and customer (hold, claim, one-tap new customer); dev shared store for tablet + computer | "Phase 8b" |
| 8c Separate bills | ✅ 11-10 | A mixed cart makes a sale order (TBV-…, paid in full) and a rental order + booking (BK-…) in one checkout; two payment sections; rent now Full / Advance / Nothing now; a receipt (RCP-…) per rental payment, else a booking slip; balance at pickup or return; unpaid rent settled at return from the deposit first; min advance in Settings | "Phase 8c" |
| 9 Reports, emails | — | AD-09 CSV + other reports, emails, invoice PDF | — |
| 10 Hardening | — | concurrency/invariant tests, a11y audit, backups, deploy | — |

Order still: 9 needs 5–7. Estimates: archive, "Phase plan".

## Open items (all phases)
**When Phase 1 code lands:** run schema-gaps §6–§9; point `booking-status.ts` at `constants.ts`; move `checkCart` / `effectiveWindow` / return-extend rules to `lib/availability.ts` and `toStoreDay` to `lib/dates.ts`; reconcile `src/validators/{product,booking,customer,kiosk}.ts`. `docs/design/motion-system.md` is also still missing (re-check motion usage when it lands; the kiosk uses only `src/lib/motion.ts` presets plus local timings for the attract crossfade and countdown rings). `docs/01-analysis/design-brief.md` and `user-flows.md`, named in the Phase 8 brief, don't exist either.

**Backend (live mode):** NextAuth not installed (`src/lib/auth/live.ts`, proxy `getToken` TODO, User model, `SETUP_TOKEN`); no route handlers yet. Each mock in `src/services/mock/*` is the reference behaviour (tables in the archive). Needs a Mongo replica set (transactions). `OfflineBanner` should poll `GET /api/health`. Private storage for ID proofs and condition photos (D-153, D-159). Untested until auth exists: `CacheGuard` on user change.

**Not built yet:** K-01 kiosk pairing + AD-07 devices (mock: "Use as a demo kiosk" on `/kiosk/pair`, D-181); kiosk service worker (offline after a reload); P-04/P-05 orders (the POS nav's `/pos/orders` 404s, prefetched in production); T2 edit booking dates; invoice void (E26); customer merge (UI stub) and delete; audit log page AD-10; invoice PDF; `POST /api/orders/quote`; barcode generation; held-cart expiry; Settings UI for `earlyPickupDays`, `minAdvanceBp`, `staffMaxDiscountPercent`.

**Known issues:** `/pos` has no `<h1>` (axe `page-has-heading-one`, pre-existing). Opening a queued list claims it; if staff then clear the cart, the list doesn't return to the queue (reload it by code). `/pos` ships zod (CheckoutPanel and CustomerPanel import validators at top level). Staff's admin-shell search shows product results that lead to the 403 panel. "Deposit offset" is a reserved method name (keep it out of `paymentMethods`). The unsaved-changes guard can't catch Back. Label sizes are code constants (`src/lib/labels.ts`). Tune `SCAN_GAP_MS` for slow Bluetooth scanners. `LazyMotion` (~25 KB) is the owner's call.

**Mock caveats:** the mock DB lives in the tab (a full reload re-seeds; uploads are `blob:` URLs); mock auth and mock services are separate stores. Wishlists are the exception: they live in the dev server's memory (`/api/dev/wishlists*`, D-187), shared by every browser and device on that server; a server restart re-seeds them. Kiosk exit PIN `2468`.

## Wishlist contract (Phase 8: the backend must implement)
Types: `src/validators/kiosk.ts`, `src/services/types.ts` (`KioskProductDTO`, `KioskFacets`, `KioskSettings`, `KioskAvailability`, `WishlistCreated`). Reference behaviour: `src/services/mock/kiosk.ts`, `wishlists.ts`. Detail table: archive "Phase 8". Device scope = `tbv_device` cookie or Admin session, else `401 DEVICE_REVOKED`.
| Endpoint | Contract |
|---|---|
| `POST /api/kiosk/wishlists` + `Idempotency-Key` | `{ customerName (required), phone (required), items: [{ productId, mode: rent \| sale, note? ≤ 200 }] (1–30, unique), eventDate? (≥ today) }` → `{ code (6, unambiguous alphabet, unique while live), qrPayload: 'TBV-WL:<code>', expiresAt (now + wishlistTtlHours) }`. Gone items or a mode the product doesn't offer → `400 VALIDATION_FAILED { unavailableProductIds }`. Same key → same answer. Store `deviceId` and **server** `createdAt` + a sequence (queue order). |
| `GET /api/wishlists?status=open` (S/A) | The POS queue (D-186, D-188): open lists oldest first, each `{ code, position, customerName, phone, createdAt, expiresAt, eventDate?, itemCount, thumbs ≤ 3, sameNumberCount (same last 10 digits), contested: [{ productId, productName, earlier: { code, customerName, createdAt } }] }`. Reference: `queue()` in `src/lib/dev-wishlist-store.ts`. |
| `GET /api/wishlists/[code]` (S/A) | `{ wishlist: { code, customerName, phone, eventDate?, createdAt, expiresAt, status: open \| claimed \| dismissed \| expired }, items: [{ product: ProductDTO, mode, available, reason?, note?, wantedEarlierBy? }] }`; `WISHLIST_NOT_FOUND` 404, `WISHLIST_EXPIRED` 410, `RATE_LIMITED`. |
| `POST /api/wishlists/[code]/claim` (S/A) | Atomic `open → claimed` (one `findOneAndUpdate`); `WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }` 409; dismissed → `INVALID_TRANSITION`. Audit `wishlist.claim`. |
| `POST /api/wishlists/[code]/dismiss` (S/A) | `open → dismissed` (customer left); else `INVALID_TRANSITION` 409. Audit `wishlist.dismiss`. |
| `GET /api/kiosk/catalogue`, `/facets`, `/featured`, `/settings`, `/products/[id]` | Public fields only; visible = active + `showOnKiosk` + `usableQty > 0`; prices omitted when `kiosk.showPrices` is off (D-165, D-169, D-171). |
| `GET /api/kiosk/products/[id]/availability?from&to` | `{ from, to, status: free \| booked \| not_rentable }` with the checkout rule on `[from, to + buffer]`; nothing else (D-166). |
| `POST /api/kiosk/exit` | `{ pin }` vs the hashed `StoreSettings.kiosk` PIN; `INVALID_PIN { attemptsLeft }`, 5 wrong → `RATE_LIMITED` 60 s; audit `kiosk.exit` (D-170). |

**Owner to confirm:** D-33–D-197 (all Proposed; D-184–D-188 and D-191–D-196 are the owner's own requests and choices, written down). Rule or data changes first: D-56, D-78, D-80, D-81, D-83, D-89, D-99–D-101, D-103, D-107, D-108, D-112, D-119, D-121, D-123–D-125, D-130, D-140, D-143–D-147, D-151, D-153, D-160, D-164, D-166 (kiosk date check, supersedes D-25), D-167 (optional phone), D-169–D-171, D-180.

## Bills contract (Phase 8c: the backend must implement)
| Endpoint | Contract |
|---|---|
| `POST /api/orders` | Same input. Mixed cart → `{ sale: { order, invoiceNumber, payments }, rental: { order, booking, bookingNumber, payments, receipt? } }` in **one** transaction (D-191); sale payments must equal the sale total; rent ≥ `minAdvanceBp`. Counters `invoice:`, `booking:`, `receipt:<year>` (D-193). |
| Receipts | Every action that takes money in on a booking (checkout, pickup, return, extend, `POST /api/orders/[id]/payments`) creates one `Receipt` and returns it as `receipt`; `GET /api/bookings/[id]` returns `receipts[]`; `PaymentDTO.receiptNumber` (D-192). |
| `POST /api/bookings/[id]/return` | `quote.rentDue`; charges = unpaid rent + late + damage, settled in that order by the deposit offset then by payments; collected ≤ `owed` (D-196). |
| `POST /api/orders/[id]/email` | `{ to?, receiptId? }`: sale → invoice; rental → that receipt or the booking slip. |

## Run and check
- `npm run dev` (mock mode default; `NEXT_PUBLIC_API_MODE=live` for live). Seed logins: `owner@bridalvault.test` (Admin), `staff@bridalvault.test` (Staff), password `Ivory-Lace-2026`; setup code `tbv-dev-setup-code-2026`.
- Mock switches: `?scenario=slow,error,offline,empty,conflict,bulk`; auth `?mock=` / `?state=` (dev only).
- Kiosk: sign in as Admin (preview) or press "Use as a demo kiosk" on `/kiosk/pair`. Staff exit: hold the top-left corner 2 s, PIN `2468`. A real tablet on the LAN: `DEV_ORIGINS=<laptop LAN IP> npm run dev`, then open `http://<laptop LAN IP>:3000/kiosk` on the tablet and the POS on the laptop.
- Checks: `npm run typecheck`, `lint`, `build`, `check:contrast`, `check:availability`, `check:checkout`, `check:bookings`.
- Browser: `npm i --no-save puppeteer`, then `node scripts/e2e/pos.mjs`, `bookings.mjs`, `kiosk.mjs`, `pos-queue.mjs [base URL]` (each resets the dev wishlist store first) (`SKIP_IDLE=1` skips the 70 s idle test; flows move by clicking: a reload re-seeds the mock DB). Perf: `npm run build && npx next start -p 3100`, then `node scripts/e2e/kiosk-perf.mjs http://localhost:3100` (`REDUCED=1`, `CPU=`).
- Last green run (Phase 8c): every check above (`check:checkout` now drives mixed carts through the handler, `check:bookings` 342 checks incl. receipts and unpaid rent), e2e 65/65 (POS), 47/47 (bookings), 51/51 (kiosk), 22/22 (queue), 0 console errors; axe clean on the two-bill checkout, the confirmation, the return dialog and Settings. Kiosk perf as in Phase 8.
