# Backend integration handoff

> **Superseded for backend work by [docs/backend/](../backend/api-contract.md) (D-229, 2026-11-17).** Stack changes since this was written: Auth.js v5, Vercel, signed direct uploads (S3 at first, Cloudinary since D-378), `@react-pdf/renderer` for PDFs (D-230–D-239). §5 (checkout transaction) and §7 (integration order) still apply.

For the developer who builds the route handlers and connects them. Everything the screens need from the server is here; you shouldn't have to read component code. Where a rule is long, this points to the contract file that owns it ([api-contract.md](../01-analysis/api-contract.md), [booking-state-machine.md](../01-analysis/booking-state-machine.md), [schema-gaps.md](../01-analysis/schema-gaps.md)).

State on 2026-11-14: the whole frontend runs on in-browser mocks with release-quality states, tests and audits ([docs/qa](../qa/README.md)). No route handler exists except the dev-only wishlist store. NextAuth isn't installed. The Phase 1 models (`src/models`, `src/lib/{constants,dates,availability}.ts`) never landed: see §9.

---

## 1. How the switch worked (removed at go-live)

**Go-live (2026-11-23, D-369): the switch is gone.** Every service calls `/api/*` (`src/services/http.ts`); `NEXT_PUBLIC_API_MODE`, `NEXT_PUBLIC_API_LIVE`, the mocks in `src/services/mock/*`, mock auth and the `?scenario=`/`?mock=` helpers no longer exist. The seed data the mocks used lives on in `scripts/seed/fixtures.ts` (`npm run db:seed`). The rest of this handoff is kept as the record of how the backend was integrated; where it says "the mock is the spec", the route handlers and their server tests are the spec now. `MAINTENANCE_MODE=1` (server) still shows `/maintenance` with `503` + `Retry-After: 300` (D-214).

## 2. Rules every handler follows
Full table: api-contract §1–2. The ones the screens depend on:

| Rule | What the frontend does with it |
|---|---|
| **Error envelope** `{ error: { code, message, details? } }` with the HTTP status from api-contract §2 | `http.ts` turns it into `ApiError(code, message, status, details)`. Screens branch on `code` and read `details` (e.g. `BOOKING_CONFLICT.details.lines`); `message` is shown to people as is, so write it as a plain sentence. |
| `401 UNAUTHENTICATED` | the screen re-checks the session and shows "Your session has ended" (D-225). Return it for a missing or deactivated session on every handler. |
| `VALIDATION_FAILED` + `details.issues` (Zod issues) | forms map `issues[].path` onto fields. Parse bodies with **the same Zod schemas** the screens use (`src/validators/*`). |
| Money | integer minor units everywhere; currency only from `StoreSettings`. |
| Dates | `YYYY-MM-DD` on the wire for days; ISO 8601 UTC for instants. "Today" is the store timezone's date (`toStoreDay`, `src/lib/day.ts`), resolved on the server for anything that depends on it. |
| Lists | `?page&pageSize` (max 100) → `{ items, page, pageSize, total }`. |
| `version` on product and settings | PATCH sends it; mismatch → `409 STALE_VERSION { current }`. |
| `Idempotency-Key` header (UUID) on every money-moving POST | store `(key, route, actor) → response` for 24 h; a replay returns the first response byte for byte. The screens keep the key across retries and only rotate it after a success or an input change. |
| Roles | enforce on the server. Staff limits: api-contract §1 "Staff limits". The UI hides admin-only actions but never relies on that. |
| Audit | every action in api-contract §1 "Audited" writes an `AuditLog` row; booking detail shows them (`BookingDetailResponse.audit`). |

Request types are `z.infer` of the schemas in `src/validators`; response types are the interfaces in `src/services/types.ts` (shapes also in api-contract §5). Import both from the handlers so the two sides can't drift.

## 3. Every service function

Auth column: **A** admin, **S** staff, **S/A** either, **D** kiosk device cookie, **D/A** device or admin preview, **Pub** public. Request schemas are in `src/validators/<file>.ts`; response types in `src/services/types.ts`. Screens: IDs from [screen-inventory.md](../01-analysis/screen-inventory.md).

### 3.1 settings (`src/services/settings.ts`) · switch 1st
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `getPublic()` | `GET /api/settings/public` | Pub | — | `PublicSettings { storeName, currency, currencyMinorDigits, timezone, locale, termsVersion }` | — | every admin and POS screen (money and date formatting, "today") |
| `getPos()` | `GET /api/settings/pos` | S/A | — | `PosSettings` (receipt profile, currency, tax, payment methods, rental rules incl. `minAdvanceBp`, `earlyPickupDays`, `staffMaxDiscountPercent`, invoice prefix, terms) | — | P-01, P-03, AD-11d / P-07 dialogs |
| `get()` | `GET /api/settings` | A | — | `StoreSettings` (`storeSettingsSchema`, incl. `version`) | `FORBIDDEN` | AD-08, AD-03, AD-04, AD-13 |
| `update(input)` | `PATCH /api/settings` | A | `storeSettingsUpdateSchema` (any sections + `version`) | `StoreSettings` | `STALE_VERSION { current }`, `VALIDATION_FAILED`, `CURRENCY_LOCKED`, `INVOICE_NUMBER_TOO_LOW { min }` | AD-08 |

### 3.2 categories (`categories.ts`) · switch 1st
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `list()` | `GET /api/categories` | S/A | — | `{ items: CategoryDTO[] }` (`{ id, name, productCount }`) | — | AD-02, AD-03, AD-04, AD-08 |
| `create(input)` | `POST /api/categories` | A | `categoryInputSchema` | `{ category }` | `DUPLICATE_CATEGORY`, `VALIDATION_FAILED` | AD-08 |
| `update(id, input)` | `PATCH /api/categories/[id]` | A | `categoryInputSchema` | `{ category }` | `DUPLICATE_CATEGORY`, `NOT_FOUND` | AD-08 |
| `remove(id)` | `DELETE /api/categories/[id]` | A | — | `204` | `CATEGORY_IN_USE { productCount }`, `NOT_FOUND` | AD-08 |

### 3.3 users (`users.ts`) · switch with auth
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `list(q)` | `GET /api/users?status&role` + page | A | — | `Paged<UserDTO>` | — | AD-06 |
| `directory()` | `GET /api/users/directory` | S/A | — | `{ users: StaffDirectoryEntry[] }` (active only; `{ id, name, role }`; never email) | — | P-03 "Closed by" |
| `create(input)` | `POST /api/users` | A | `inviteUserSchema` | `{ user, invite: { url, expiresAt } }` (link returned once; also emailed) | `DUPLICATE_EMAIL` | AD-06 |
| `update(id, input)` | `PATCH /api/users/[id]` | A | `updateUserSchema` | `{ user }` | `LAST_ADMIN`, `SELF_CHANGE_NOT_ALLOWED`, `INVALID_TRANSITION`, `NOT_FOUND` | AD-06 |
| `sendInvite(id, input)` | `POST /api/users/[id]/invite` | A | `sendInviteSchema` (`{ purpose: invite \| reset }`) | `{ url, expiresAt }` (rotates the token) | `INVALID_TRANSITION`, `NOT_FOUND` | AD-06 |
| `revokeInvite(id)` | `DELETE /api/users/[id]/invite` | A | — | `204` | `NOT_FOUND` | AD-06 |

### 3.4 products (`products.ts`) · switch 2nd
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `list(q)` | `GET /api/products?q&category&mode&status&size&colour&availableFrom&availableTo&ids` + page | S/A | `ProductListQuery` (q = name, SKU or barcode; `availableFrom/To` = rentable and free on every day of `[from, to + buffer]`) | `Paged<ProductDTO>` sorted by name; `costPrice` only for A | — | AD-02, AD-05, P-01 search, admin global search |
| `get(id)` | `GET /api/products/[id]` | S/A | — | `{ product: ProductDTO }` | `NOT_FOUND` | AD-04, AD-04e |
| `create(input)` | `POST /api/products` | A | `productCreateSchema` | `{ product }` | `DUPLICATE_SKU`, `DUPLICATE_BARCODE` (`details.field`), `VALIDATION_FAILED` | AD-03 |
| `update(id, input)` | `PATCH /api/products/[id]` | A (S: `status=out_of_service` + `reason` only) | `productUpdateSchema` (`null` clears an optional field; `version` required) | `{ product }` | `STALE_VERSION`, `DUPLICATE_*`, `STOCK_BELOW_BOOKED { maxBooked, day }`, `PRODUCTS_HAVE_BOOKINGS`, `FORBIDDEN` | AD-04e, AD-04 actions |
| `bulk(input)` | `POST /api/products/bulk` | A | `productBulkSchema` (≤ 500 ids; activate / deactivate / set_category) | `{ updated, skipped: [{ id, name, reason }] }` | `PRODUCTS_HAVE_BOOKINGS { products }` unless `confirmFutureBookings`, `NOT_FOUND` | AD-02, AD-04 |
| `byBarcode(code)` | `GET /api/products/by-barcode/[code]` | S/A | — | `{ product }` | `UNKNOWN_BARCODE { code }` (404) | P-01 scan, AD-03 duplicate check |
| `facets()` | `GET /api/products/facets` | S/A | — | `{ sizes, colours }` | — | AD-02, AD-03 |
| `availability(id, range)` | `GET /api/products/[id]/availability?from&to` | S/A | `availabilityQuerySchema` | `ProductAvailability { from, to, today, stockQty, usableQty, windows[], freeByDay }` (windows carry `bookingNumber`, `customerName`, effective `blockedUntil`) | `NOT_FOUND`, `VALIDATION_FAILED` | AD-04 timeline, P-01 dates picker |
| `uploadImage(file)` | `POST /api/uploads/product-images` (multipart `file`) | A | jpg/png/webp ≤ 5 MB | `{ image: { url } }` | `VALIDATION_FAILED` | AD-03, AD-04e (see §6) |

### 3.5 customers (`customers.ts`) · switch 3rd
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `list(q)` | `GET /api/customers?q&filter` + page | S/A | q = name, phone or email; `filter=upcoming\|out\|balance_due\|deposit_held\|no_bookings` | `Paged<CustomerListItem>` (+ bookingCount, nextDate, hasItemOut, balanceDue, depositHeld, lastVisitAt, duplicateCount) | — | AD-12, P-13, P-01 customer search, P-02 phone match, admin search |
| `create(input)` | `POST /api/customers` | S/A | `customerCreateSchema` | `{ customer }` | `DUPLICATE_PHONE { customerId, name, field }` (last 10 digits), `VALIDATION_FAILED` | P-01 quick add |
| `get(id)` | `GET /api/customers/[id]` | S/A | — | `CustomerProfile { customer, createdAt, measurementHistory, idProofs (metadata only), orders, bookings, totalSpend, depositHeld, balanceDue }` | `NOT_FOUND` | AD-12d, P-14 |
| `update(id, input)` | `PATCH /api/customers/[id]` | S/A | `customerUpdateSchema` (`measurements` adds a dated entry) | `CustomerProfile` | `DUPLICATE_PHONE`, `VALIDATION_FAILED`, `NOT_FOUND` | AD-12d |
| `duplicates(id)` | `GET /api/customers/[id]/duplicates` | S/A | — | `{ items: [{ customer, matchedOn, bookingCount }] }` | `NOT_FOUND` | AD-12d |
| `uploadIdProof(id, file, kind)` | `POST /api/customers/[id]/id-proofs` (multipart `file`, `kind`) | S/A | JPG/PNG/WebP/PDF ≤ 5 MB | `{ idProof: IdProofDTO }` (never a URL) | `VALIDATION_FAILED`, `NOT_FOUND` | AD-12d (see §6) |
| `idProofUrl(id, proofId)` | `GET /api/customers/[id]/id-proofs/[proofId]` | S/A | — | `{ url, expiresAt }` signed, 5 min; audited | `NOT_FOUND` | AD-12d |
| `removeIdProof(id, proofId)` | `DELETE /api/customers/[id]/id-proofs/[proofId]` | A | — | `204`, audited | `NOT_FOUND` | AD-12d |

### 3.6 availability (`availability.ts`) · switch with bookings + orders
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `check(input)` | `POST /api/availability/check` | S/A | `availabilityCheckSchema` (rental **and** sale lines, cart order, optional `excludeBookingId`) | `AvailabilityCheckResult { ok, today, lines: [{ lineIndex, type, productId, requestedQty, availableQty, usableQty, status: available\|last_one\|unavailable\|product_unavailable, reason?, blockedFrom?, blockedUntil?, bufferDays?, conflicts, nextAvailableStart? }] }`. Advisory, no lock. | `VALIDATION_FAILED` | P-01 every cart line |

Reference implementation: `checkCart()` in `src/services/mock/availability.ts`, unit-tested in `availability.test.ts` (§5).

### 3.7 orders (`orders.ts`) · switch with bookings + availability
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `create(input, { idempotencyKey })` | `POST /api/orders` | S/A | `bookingCreateSchema` (lines, payments, customerId, wishlistCode, termsAccepted/termsVersion, discountReason, salesStaffId) | `CheckoutResult { sale?: { order, invoiceNumber, payments }, rental?: { order, booking, bookingNumber, payments, receipt? } }`: a mixed cart = sale order + rental order **in one transaction**, both or neither (D-191) | `BOOKING_CONFLICT`, `STOCK_INSUFFICIENT`, `PRODUCT_UNAVAILABLE`, `PRODUCT_NOT_SELLABLE/RENTABLE { lineIndex }`, `BACKDATE_NOT_ALLOWED`, `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE`, `FORBIDDEN` | P-03 (see §5) |
| `list(q)` | `GET /api/orders?from&to&createdBy&status&kind&q` + page | S/A | q = invoice, booking or receipt number, or customer name | `Paged<OrderSummary>` newest first | — | P-05, admin search |
| `get(id)` | `GET /api/orders/[id]` | S/A | — | `{ order: OrderDTO, payments, bookings }` | `NOT_FOUND` | P-01 confirmation, P-05 drawer, AD-11i |
| `addPayment(id, input, key)` | `POST /api/orders/[id]/payments` | S/A | `orderPaymentSchema` (+ `bookingId?`) | `{ payment, balanceDue, receipt? }` (money in on a booking issues a receipt RCP-…) | `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE { balanceDue }`, `INVALID_TRANSITION` | AD-11d / P-07 payment dialog |
| `refund(id, input, key)` | `POST /api/orders/[id]/refunds` | A | `refundSchema` (`kind: refund\|deposit_refund`, `bookingId?`) | `{ payment, order }` | `REFUND_EXCEEDS_PAID { refundable }`, `DEPOSIT_REFUND_EXCEEDS_HELD { held }`, `FORBIDDEN` | AD-11d refund dialog |
| `email(id, body)` | `POST /api/orders/[id]/email` | S/A | `{ to?, receiptId?, document?: 'invoice' }` | `{ queued: true, to }` (renders `invoice` template, PDF attached) | `VALIDATION_FAILED` | P-01 confirmation, AD-11i |
| `invoiceUrl(id, q)` | `GET /api/orders/[id]/invoice?format=a4\|thermal&bookingId` | S/A | — | `application/pdf` (headless Chrome renders the preview page once `[data-print-ready]` is set, D-199). A link the browser opens, not a fetch. | `NOT_FOUND` | AD-11i "Download PDF" |

### 3.8 bookings (`bookings.ts`) · switch with orders + availability
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `list(q)` | `GET /api/bookings?status&due&from&to&productId&customerId&q&period` + page | S/A | `due=pickup_today\|return_today\|overdue`; `period=current\|past` (D-105 sort rules) | `Paged<BookingSummary>` | — | AD-11, P-06, AD-11 calendar, P-12, AD-01 recent, AD-04 history |
| `counts(q)` | `GET /api/bookings/counts` | S/A | the list filters without status/period | `{ all, reserved, picked_up, returned, completed, cancelled }` | — | AD-11, P-06 tabs |
| `get(id)` | `GET /api/bookings/[id]` | S/A | — | `BookingDetailResponse { booking, payments, returns, receipts, audit (oldest first), collisions }` (every action below returns this shape too) | `NOT_FOUND` | AD-11d, P-07, AD-11i, booking drawer, P-01 confirmation |
| `update(id, input)` | `PATCH /api/bookings/[id]` | S/A | `bookingNotesSchema` | detail | `NOT_FOUND`, `VALIDATION_FAILED` | AD-11d notes |
| `pickup(id, input, key)` | `POST /api/bookings/[id]/pickup` | S/A | `pickupSchema` (`checklist.idChecked` must be true; `overrideBalance` + reason A only) | detail + `payments` (+ `receipt`) | `INVALID_TRANSITION`, `PICKUP_BALANCE_DUE { balanceDue, depositDue }`, `PICKUP_TOO_EARLY { earliest }`, `FORBIDDEN`, `PAYMENT_*` | P-08 |
| `return(id, input, key?)` | `POST /api/bookings/[id]/return` | S/A | `returnSchema`; `dryRun: true` → `{ quote: ReturnQuote }` only | `ReturnResult` = detail + `quote` + `nextBookingConflicts` (+ `receipt`) | `INVALID_TRANSITION`, `DEPOSIT_REFUND_EXCEEDS_HELD`, `FORBIDDEN` (late-fee override / backdate by S) | P-09 (dry run on every change) |
| `extend(id, input, key?)` | `POST /api/bookings/[id]/extend` | S/A | `extendSchema`; `dryRun: true` → `{ quote: ExtendQuote }` | detail + `quote` (+ `receipt`) | `BOOKING_CONFLICT { lines, latestEnd, currentEnd, requestedEnd }`, `INVALID_TRANSITION`, `VALIDATION_FAILED` | P-10 |
| `cancel(id, input, key)` | `POST /api/bookings/[id]/cancel` | S/A | `cancelSchema` (reason + refunds) | detail | `INVALID_TRANSITION`, `FORBIDDEN` (S after start day), `REFUND_EXCEEDS_PAID`, `DEPOSIT_REFUND_EXCEEDS_HELD` | P-11 |
| `complete(id, input)` | `POST /api/bookings/[id]/complete` | S/A | `completeSchema` (`note` required when cleaning ends early) | detail | `INVALID_TRANSITION`, `VALIDATION_FAILED` | AD-11d "Mark cleaned" |
| `uploadPhoto(file)` | `POST /api/uploads/booking-photos` (multipart `file`) | S/A | JPG/PNG/WebP ≤ 5 MB | `{ image: { url } }` private (see §6) | `VALIDATION_FAILED` | P-08, P-09 condition photos |

Status rules, money per transition and edge cases E1–E27: booking-state-machine.md §3–§7. Return settlement order (unpaid rent → late fees → damage, deposit offset first, D-196): `settleReturn()` in `src/lib/rental-fees.ts`; the mock's `return` is the reference.

### 3.9 dashboard, reports, emails · switch 5th
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `dashboard.get()` | `GET /api/dashboard` | S/A | — | `DashboardDTO { asOf, today, tomorrow, kpis, schedule, alerts }`; money fields omitted for S | — | AD-01 |
| `reports.revenue(q)` | `GET /api/reports/revenue` | A | range (`preset` \| `from&to` \| `days`) + `compare` + `group=day\|week\|month` | `RevenueReport` | `VALIDATION_FAILED` | AD-09, AD-01 chart |
| `reports.items(q)` | `GET /api/reports/items` | A | range + compare | `ItemsReport` | `VALIDATION_FAILED` | AD-09 |
| `reports.balances()` | `GET /api/reports/balances` | A | — | `BalancesReport` (as of today) | — | AD-09 |
| `reports.overdue(q)` | `GET /api/reports/overdue` | A | range + compare | `OverdueReport` | `VALIDATION_FAILED` | AD-09 |
| `reports.staff(q)` | `GET /api/reports/staff` | A | range + compare | `StaffReport` (closers by value closed, D-207) | `VALIDATION_FAILED` | AD-09 |
| `reports.csv(name, q)` | `GET /api/reports/[name]?…&format=csv` | A | as JSON | `text/csv` UTF-8 BOM, CRLF, `Content-Disposition` filename `<report>-<from>-to-<to>.csv`; columns `src/lib/report-csv.ts` | `VALIDATION_FAILED` | AD-09 |
| `emails.sendTest(input)` | `POST /api/emails/test` | A | `{ template, to }` | `{ queued: true, to }` subject "[Test] …" | `VALIDATION_FAILED`, `RATE_LIMITED` (10/h) | AD-13 |

Report definitions and range rules: api-contract §3.9 and `src/lib/reports.ts` (pure, unit-tested). Reference numbers: `src/services/mock/reports.ts`. Email bodies are pure functions: `renderEmail()` in `src/lib/email/templates.ts`; the daily reminder job and `EmailLog` are in api-contract §3.10.

### 3.10 kiosk and wishlists · switch last
| Function | Endpoint | Auth | Request | Response | Errors | Screens |
|---|---|---|---|---|---|---|
| `kiosk.settings()` | `GET /api/kiosk/settings` | D/A | — | `KioskSettings { storeName, locale, timezone, currency, currencyMinorDigits, showPrices, idleSeconds, wishlistTtlHours }` | `DEVICE_REVOKED` | all kiosk screens |
| `kiosk.catalogue(q)` | `GET /api/kiosk/catalogue` | D/A | `kioskCatalogueQuerySchema` | `Paged<KioskProductDTO>` (active, `showOnKiosk`, `usableQty > 0`; prices omitted when `showPrices` is off) | `DEVICE_REVOKED` | K-03 |
| `kiosk.facets()` | `GET /api/kiosk/facets` | D/A | — | `KioskFacets` | `DEVICE_REVOKED` | K-03 |
| `kiosk.featured()` | `GET /api/kiosk/featured` | D/A | — | `{ items }` ≤ 6 with a photo | `DEVICE_REVOKED` | K-02 |
| `kiosk.product(id)` | `GET /api/kiosk/products/[id]` | D/A | — | `{ product: KioskProductDTO }` | `NOT_FOUND`, `DEVICE_REVOKED` | K-04 |
| `kiosk.availability(id, r)` | `GET /api/kiosk/products/[id]/availability?from&to` | D/A | `kioskAvailabilityQuerySchema` (≥ today, ≤ 30 days) | `{ from, to, status: free\|booked\|not_rentable }`, nothing else | `VALIDATION_FAILED`, `NOT_FOUND`, `DEVICE_REVOKED` | K-04 date check |
| `kiosk.createWishlist(input, key)` | `POST /api/kiosk/wishlists` | D | `wishlistCreateSchema` | `{ code, qrPayload: 'TBV-WL:<code>', expiresAt }`; server `createdAt` + sequence = queue order | `VALIDATION_FAILED { unavailableProductIds }`, `DEVICE_REVOKED` | K-05 |
| `kiosk.verifyExitPin(pin)` | `POST /api/kiosk/exit` | D/A | `kioskExitSchema` | `{ ok: true }`, audited | `INVALID_PIN { attemptsLeft }`, `RATE_LIMITED { retryAfterSec }` | kiosk staff exit |
| `wishlists.queue()` | `GET /api/wishlists?status=open` | S/A | — | `{ items: WishlistQueueEntry[] }` oldest first, with `contested` and `sameNumberCount` | — | P-02 |
| `wishlists.get(code)` | `GET /api/wishlists/[code]` | S/A | — | `{ wishlist, items: [{ product, mode, available, reason?, note?, wantedEarlierBy? }] }` | `WISHLIST_NOT_FOUND`, `WISHLIST_EXPIRED`, `RATE_LIMITED` | P-02 loader |
| `wishlists.claim(code)` | `POST /api/wishlists/[code]/claim` | S/A | — | `{ wishlistId }`; atomic `open → claimed` (one `findOneAndUpdate`) | `WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }`, `WISHLIST_EXPIRED`, `INVALID_TRANSITION` | P-02 "Open and bill" |
| `wishlists.dismiss(code)` | `POST /api/wishlists/[code]/dismiss` | S/A | — | `204`, audited | `INVALID_TRANSITION`, `WISHLIST_EXPIRED` | P-02 |

Full wishlist contract: PROGRESS.md "Wishlist contract". The dev-only store `src/lib/dev-wishlist-store.ts` (`queue()`, `contested`) is the reference for ordering.

### 3.11 Not called yet (contract exists, no screen)
`POST /api/orders/quote`, `POST /api/orders/[id]/void`, `PATCH /api/bookings/[id]` date edits (T2), `POST /api/customers/[id]/merge`, `DELETE /api/customers/[id]`, devices (`/api/devices*`, AD-07 / K-01), `GET /api/audit` (AD-10), `POST /api/barcodes`, `POST /api/labels`, `GET /api/health` (see §8).

## 4. Auth with NextAuth

**Contract:** `AuthClient` in `src/lib/auth/types.ts`. Implement each method in `src/lib/auth/live.ts` (stubs today); screens don't change. Turn it on with `NEXT_PUBLIC_API_LIVE=auth,users` (or `API_MODE=live`).

**Session shape the UI reads** (`Session` in `types.ts`, same as NextAuth's):
```ts
{ user: { id: string; name: string; email: string; role: 'admin' | 'staff' }, expires: string /* ISO */ }
```
Put `id` and `role` on the JWT in the `jwt` callback and copy them to `session.user` in the `session` callback. In the session callback, **re-check `User.status`**: a deactivated user gets no session (api-contract §1). Every handler gets the user from `auth()` / `getServerSession` and checks the role itself.

| Method | Implement as |
|---|---|
| `getSession()` | NextAuth `getSession()`; return `null` when signed out. Polled every 30 s, on focus, on navigation and after any `401` (D-225) |
| `signIn(input)` | Credentials provider + `signIn('credentials', { ...input, redirect: false })`. Unknown email, wrong password and deactivated user all → `INVALID_CREDENTIALS` (same message). 5 failures per email in 15 min → `RATE_LIMITED` with `retryAfterSec` (custom `CredentialsSignin` code). Then `getSession()` |
| `signOut()` | `signOut({ redirect: false })`; the screen navigates |
| `getSetupStatus()` | `GET /api/setup/status` → `{ needsSetup }` |
| `setup(input)` | `POST /api/setup` (`setupSchema`; checks `SETUP_TOKEN` env; creates the admin + `StoreSettings.storeName`; audited), then `signIn` |
| `getToken(token, purpose)` | `GET /api/invites/[token]` (hashed lookup; purpose must match) → `TokenInfo`; `INVITE_INVALID / USED / EXPIRED` |
| `acceptInvite(token, input)` | `POST /api/invites/[token]/accept` (`acceptInviteSchema`), then `signIn` |
| `requestReset(input)` | `POST /api/password-reset` → always `202`; emails `password-reset` if the account is active; `RATE_LIMITED` |
| `resetPassword(token, input)` | `POST /api/invites/[token]/accept` with a reset token (`resetPasswordSchema`); doesn't sign in |

Return `AuthResult` (`{ ok: true, data } | { ok: false, error: { code, message, retryAfterSec? } }`); network failures → `NETWORK`.

**Middleware (`src/proxy.ts`).** Replace the TODO in `readSession()` with `getToken({ req })` and map `{ id, name, email, role, exp }` to `Session`; set `expired: true` when the token has expired so the redirect carries `reason=session-expired`. The route rules are already written (screen-inventory §0): `/admin/*` Admin (Staff allowed on `/admin/bookings*` and `/admin/customers*`), `/pos/*` either role, `/kiosk/*` a `tbv_device` cookie or an Admin, signed-in users bounced off `/login`. The proxy is a UX guard only.

**Also:** delete or keep the mock-only pieces (`mock.ts`, `mock-cookie.ts`, `DevStateSwitcher`), which never render in production. Test `CacheGuard` (`src/components/DataProvider.tsx`): it clears the SWR cache when the signed-in user changes.

## 5. Concurrency: creating bookings

The hard rule: a rental line blocks `[startDate, endDate + bufferDays]`; two windows overlap when `existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom`; only `reserved`, `picked_up` and `returned` block; an overdue picked-up item keeps blocking until today + its buffer (D-89). **Nobody can override a conflict.**

`POST /api/availability/check` is advisory (no lock, no hold). The guarantee comes only from checkout. **MongoDB must run as a replica set** (transactions).

`POST /api/orders` must:
1. Look up the `Idempotency-Key`. Seen → return the stored response, do nothing else.
2. Parse with `bookingCreateSchema`; check role rules (staff discount cap, backdating Admin-only), payment methods against settings.
3. `session.withTransaction(async () => { … })`:
   1. **Take a write lock per product** in the cart, in a fixed order (sorted ids) to avoid deadlocks: `Product.updateOne({ _id }, { $inc: { availabilityRev: 1 } }, { session })`. Two checkouts that touch the same product now conflict at the storage layer (`WriteConflict`; `withTransaction` retries, and the retry re-reads). Use a dedicated counter, not the edit `version`: E1 says "bumps `product.version`", but that field drives `STALE_VERSION` on product edits, so every sale would break an admin's open edit form.
   2. **Re-read** the blocking bookings of those products **inside the transaction** and re-run the check with the same pure function (`checkCart` semantics: lines in cart order, earlier lines of the same cart count as taken, sales must leave every future booking its units).
   3. Any line fails → abort and answer `409 BOOKING_CONFLICT` (or `STOCK_INSUFFICIENT` / `PRODUCT_UNAVAILABLE`) with `details.lines[]` exactly as `AvailabilityCheckResult` lines (the screen flags those lines, offers the next free dates, keeps the cart).
   4. Re-price on the server with `src/lib/pricing.ts` (never trust client totals); snapshot unit price, deposit and buffer on every booking line.
   5. Issue numbers from counters in the same transaction (`findOneAndUpdate` + `$inc` on `invoice:<year>`, `booking:<year>`, `receipt:<year>`, D-193).
   6. Insert the sale order and/or the rental order + its booking + payments (append-only) + receipt + audit rows. A mixed cart is **both or neither** (D-191).
   7. With a `wishlistCode`, record the order on that wishlist (`orderId`). Staff already claimed it when they opened it (`POST /api/wishlists/[code]/claim`, D-190); `WISHLIST_CLAIMED.details.orderId` reads it.
4. Store the response under the idempotency key; return it.

The same lock-and-recheck applies to **extend** (with `excludeBookingId` = the booking itself; conflict answers `latestEnd`), **date edits** (T2, not built) and **un-archiving / raising stock**. Pickup, return, cancel and complete change status only; guard them with a conditional update on the current status (`{ _id, status: 'reserved' }` → `INVALID_TRANSITION` if no match) so two terminals can't both pick up.

Reference and tests: `checkCart`, `effectiveWindow`, `freeByDay`, `overlaps` in `src/services/mock/availability.ts` (pure; move to `src/lib/availability.ts` with Phase 1) and `availability.test.ts` (boundary days, buffers, cart-internal holds, sales vs future bookings, overdue items, excludeBookingId). `npm run check:availability` cross-checks the timeline maths. Invariants to keep as a server-side test: booking-state-machine §6.

What the screens already do for you: the checkout button locks on submit and reuses one key per attempt (E21); a lost race shows the conflict and keeps the cart (tested: `e2e/flows/rental-checkout.spec.ts` "lost race"); offline, every money action is disabled and the cart persists (E11).

## 6. File uploads
| Upload | Endpoint | Storage | How the UI shows it | Rules |
|---|---|---|---|---|
| Product photos | `POST /api/uploads/product-images` (A) | **public** bucket or CDN path | `next/image` with `sizes` (optimised) | jpg/png/webp ≤ 5 MB; check the magic bytes, not the extension; strip EXIF; return `{ image: { url } }`; the form saves `images[{ url, alt }]` (alt required). **Add the host to `images.remotePatterns` in `next.config.ts`**, or the photos won't render. Kiosk photos also carry a tiny blurred `placeholder` data URI (D-168): generate it at upload. |
| Booking condition photos | `POST /api/uploads/booking-photos` (S/A) | **private** | `next/image unoptimized` thumbnails linking to the full photo | JPG/PNG/WebP ≤ 5 MB. Store a key, not a URL. `BookingDTO.pickup.photos` and `ReturnRecordDTO.photos` must be **short-lived signed URLs generated per response** (e.g. 15 min), or a session-checked proxy route. Never a public URL. |
| Customer ID proofs | `POST /api/customers/[id]/id-proofs` (S/A, multipart `file` + `kind`) | **private**, encrypted at rest | metadata only; "View" asks `GET …/id-proofs/[proofId]` for a link | JPG/PNG/WebP/PDF ≤ 5 MB. DTO never carries a URL (D-153). The view link is signed for **5 minutes** and each view is audited. Delete is Admin-only and audited. Never logged, never in emails. |

All three: virus-scan if the host offers it; reject anything else with `VALIDATION_FAILED` and a sentence the screen can show ("Use a JPG, PNG or WebP photo up to 5 MB."). Product uploads report progress (the client uses XHR), so don't buffer the whole body before answering.

## 7. Integration order (one step at a time)
Each step: build the handlers, add the service names to `NEXT_PUBLIC_API_LIVE`, rebuild, run the checks listed, then move on. Data that crosses steps must exist on the real side first, which is why the order matters: the mock database lives in the browser and can't see real records.

| Step | Switch live | Handlers | Screens that move to real data | Check |
|---|---|---|---|---|
| 0 | — | models + `src/lib/{constants,dates,availability}.ts` (schema-gaps §6–§9 checklist); `/api/health`; seed script (port `buildSeed()` from `src/services/mock/fixtures.ts` so the e2e data exists) | none | `npm test`, `check:*` scripts against the shared libs |
| 1 | `auth,users` | §4 + §3.3 | login, setup, invite, reset, 403, AD-06, POS "Closed by" | sign in as each role; deactivate a user while signed in → session-expired modal; proxy redirects (`e2e/audit/states.spec.ts` "permission"). Expected while the rest is mock: the mocks act as the real signed-in user (they call `auth.getSession()`), but look names up in their seed users, so "taken by" names on mock records can read as unknown |
| 2 | `settings,categories,emails` | §3.1, §3.2, `POST /api/emails/test` | AD-08, AD-13; money/date formatting everywhere | change currency format → admin screens follow; stale version on two tabs |
| 3 | `products` | §3.4 + product-image uploads (§6) | AD-02 … AD-05, POS search and scan | `e2e/flows/add-product.spec.ts`; duplicate SKU/barcode; deactivate with bookings (E19) |
| 4 | `customers` | §3.5 + ID proofs (§6) | AD-12, AD-12d, P-13, P-14, POS customer search and quick add | duplicate phone; ID proof view link expires |
| 5 | `availability,orders,bookings` **together** (they share the transaction) | §3.6–§3.8, §5, booking photos, receipts, invoice PDF | P-01 … P-12, AD-11 …, AD-11i | `e2e/flows/rental-checkout.spec.ts`, `return.spec.ts`; two browsers checking out the last unit at once → one wins, one sees the conflict; replay a checkout with the same key → same response, one order |
| 6 | `dashboard,reports` | §3.9; daily email job + `EmailLog` | AD-01, AD-09 | compare with the mock's numbers on the same seed; CSV opens in Excel |
| 7 | `kiosk,wishlists` | §3.10; device pairing (AD-07, K-01) | K-01 … K-06, P-02 | kiosk tablet + POS on the LAN; two tills claim one list → one wins. **Also server-render page 1 of `/kiosk/catalogue`** (pass the first page as initial data) so photos are in the HTML: the remaining Lighthouse gap on slow networks (qa/performance.md) |
| 8 | `NEXT_PUBLIC_API_MODE=live`, drop `NEXT_PUBLIC_API_LIVE` | delete `/api/dev/wishlists*` usage (they turn themselves off when kiosk and wishlists are live), point `OfflineBanner` at `/api/health` | all | full `npm run e2e` + `npm run audit` against a seeded staging DB; Lighthouse (`scripts/lighthouse.mjs`) |

Running the Playwright suite against live: done at go-live (D-371). `npm run e2e` seeds a throwaway database and signs in for real; `E2E_BASE=https://staging… npm run e2e` runs it against staging (docs/backend/deployment.md §7).

## 8. Things the frontend expects that aren't endpoints
- **`GET /api/health` → `{ ok: true, time }`**: the offline banner uses `navigator.onLine` today; switch `useOnline` to also poll this (api-contract §3.9) so a dead server reads as offline.
- **`/offline`** is static and ready to be the navigation fallback of a kiosk service worker (not built).
- **Maintenance:** `MAINTENANCE_MODE=1` on the server during deploys (§1).
- **PDF renderer:** headless Chrome loads `/admin/bookings/[id]/invoice?format=a4|thermal` (or the sale invoice) with the caller's session, waits for `[data-print-ready]`, prints with `preferCSSPageSize` (D-199, OQ-30).
- **Time zone:** the server computes "today" in `StoreSettings.timezone`; never the server clock's zone.

## 9. Known gaps to settle while building
- Phase 1 code is missing: validators `product.ts`, `booking.ts`, `customer.ts`, `kiosk.ts` were written from the contract (D-99, D-120, D-125, D-165); reconcile them with the models (schema-gaps §6–§9, §11). `OrderDTO` needs `termsVersion` and a snapshotted tax rate (schema-gaps §11).
- `src/lib/booking-status.ts`, `day.ts` (`toStoreDay`) and `services/mock/availability.ts` are interim homes for what Phase 1 called `constants.ts`, `dates.ts`, `availability.ts`. Move them; the mocks and the server must call the same functions.
- Decisions D-33 to D-227 are *Proposed*; the ones that change data or rules are listed in PROGRESS.md "Owner to confirm". Build to them, but flag any you disagree with before writing data.
