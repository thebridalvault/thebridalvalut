# API Contract (v0, mock-first)

> **Superseded for backend work by [docs/backend/api-contract.md](../backend/api-contract.md) and [permissions.md](../backend/permissions.md) (D-229, 2026-11-17).** Kept as the frontend-era history.

The frontend is built against this contract with mocks from Phase 2. The real handlers replace the mocks one by one with no screen changes.

## 1. Conventions

| Topic | Rule |
|---|---|
| Base | `/api/*`, Next.js route handlers, JSON in and out unless noted (PDF, CSV, multipart) |
| Auth | **Session** = NextAuth JWT cookie (`role` claim). **Device** = httpOnly `tbv_device` cookie (kiosk). Handlers check auth; middleware isn't trusted. |
| Money | Integer minor units (`number`, int ≥ 0). Currency is in `StoreSettings`, never per request. |
| Dates | Wire format `YYYY-MM-DD` (date only). Server stores UTC midnight `Date`. Timestamps are ISO 8601 UTC. |
| IDs | 24-hex Mongo ObjectId strings |
| Lists | `?page=1&pageSize=25` → `{ items, page, pageSize, total }` |
| Concurrency | Editable docs (product, settings) carry `version`. A PATCH must send it; a mismatch returns `STALE_VERSION`. |
| Idempotency | `POST /api/orders` and every money-moving POST need an `Idempotency-Key` header (UUID). A replay returns the original 2xx response. |
| Errors | `{ "error": { "code": "BOOKING_CONFLICT", "message": "…", "details": { … } } }` |
| Validation | Request bodies are parsed with the Zod schemas in `src/validators`. Client and server share them. |
| Types in client code | `z.infer<typeof X>` from `src/validators` only. **Never import `src/models`.** |

### Roles and account policy
| Rule | Detail |
|---|---|
| Roles | `admin`, `staff` (NextAuth session). Kiosk = **paired device** (`tbv_device` cookie), not a user. Customers have no accounts. |
| No public signup | `/setup` works only while 0 admins exist **and** with the `SETUP_TOKEN` env value. Staff join by invite (`/accept-invite/[token]`): single-use hashed token, 72 h. Password reset links (self-service, D-56, or admin-sent) open `/reset-password/[token]`: single-use, 1 h. Login: 5 failures per email in 15 min → 5 min `RATE_LIMITED` (D-61). |
| Deactivation | `status=deactivated`. The session callback re-checks status on every request. Users are never hard-deleted. The last active admin can't be deactivated or demoted (`LAST_ADMIN`). |
| Admin | Can do everything Staff can, plus the admin-only actions below |
| Admin-only | Product create/edit, price and deposit changes, archive. Users, devices, settings, reports, audit. Void invoice, refund a sale. Backdated booking. Waive late fee. Pickup with balance due. Customer merge/delete. |
| Staff limits | No cost price in DTOs. May set `status=out_of_service` (with reason) only. Discounts up to `staffMaxDiscountPercent` (default 0). Can cancel only `reserved` bookings. Date edits forward only. Dashboard shows counts, no money (OQ-18). |
| Nobody | Can override an availability conflict |
| Audited | Price/deposit change, archive, out-of-service, booking cancel/extend/date-edit/backdate, mark-ready-early, payment, refund, deposit refund, damage charge, fee waiver, void, settings, user invite/role/deactivate, device pair/revoke |
| Kiosk device scope | `catalogue:read`, `wishlist:create`, plus a yes/no date check and the staff exit PIN check (Phase 8, D-166, D-170). No customer PII, no cost price, no stock counts, no bookings. |

### Shared primitives (proposed `src/validators/common.ts`)
```ts
export const ObjectId = z.string().regex(/^[a-f0-9]{24}$/);
export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Money = z.number().int().nonnegative();
export const Page = z.object({ page: z.coerce.number().int().min(1).default(1),
                               pageSize: z.coerce.number().int().min(1).max(100).default(25) });
```

## 2. Error codes

| Code | HTTP | When | `details` |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Zod parse failed | `{ issues: ZodIssue[] }` |
| `UNAUTHENTICATED` | 401 | No session or device | — |
| `DEVICE_REVOKED` | 401 | Kiosk device revoked | — |
| `INVALID_PIN` | 403 | Wrong kiosk exit PIN (D-170) | `{ attemptsLeft }` |
| `FORBIDDEN` | 403 | Wrong role | `{ required: Role[] }` |
| `BACKDATE_NOT_ALLOWED` | 403 | Staff start date < today | — |
| `SETUP_TOKEN_INVALID` | 403 | Wrong `SETUP_TOKEN` | — |
| `NOT_FOUND` | 404 | Generic | — |
| `UNKNOWN_BARCODE` | 404 | Barcode lookup miss | `{ code }` |
| `SETUP_NOT_AVAILABLE` | 404 | An admin already exists | — |
| `WISHLIST_NOT_FOUND` | 404 | Bad code | — |
| `BOOKING_CONFLICT` | 409 | Availability failed | `{ lines: [{ lineIndex, productId, requestedQty, availableQty, conflicts: [{ kind, bookingId?, cartLineIndex?, status?, blockedFrom, blockedUntil, endDate?, qty }], nextAvailableStart? }] }` (D-121) |
| `STOCK_INSUFFICIENT` | 409 | Sale qty > free stock | `{ lines: [{ lineIndex, productId, requestedQty, availableQty }] }` |
| `PRODUCT_UNAVAILABLE` | 409 | Archived, out of service or lost | `{ productId, status }` |
| `INVALID_TRANSITION` | 409 | Booking status disallows the action | `{ from, action }` |
| `PICKUP_BALANCE_DUE` | 409 | Balance unpaid at pickup | `{ balanceDue, depositDue }` |
| `PICKUP_TOO_EARLY` | 409 | Before start − early days | `{ earliest }` |
| `DUPLICATE_BARCODE` | 409 | Barcode in use | `{ productId, field: 'barcode' }` |
| `DUPLICATE_SKU` | 409 | SKU in use (D-99) | `{ productId, field: 'sku' }` |
| `STOCK_BELOW_BOOKED` | 409 | Stock lowered below the units booked on a day from today (D-107) | `{ maxBooked, day }` |
| `PRODUCTS_HAVE_BOOKINGS` | 409 | Deactivating products that still have blocking bookings, without `confirmFutureBookings` (E19, D-100) | `{ products: [{ id, name, bookingCount }] }` |
| `DUPLICATE_EMAIL` | 409 | User email in use | — |
| `DUPLICATE_PHONE` | 409 | Customer phone in use (last 10 digits, D-125) | `{ customerId, name, field: 'phone' }` |
| `LAST_ADMIN` | 409 | Would leave zero admins | — |
| `SELF_CHANGE_NOT_ALLOWED` | 409 | An admin changes their own role or status (D-81) | — |
| `CATEGORY_IN_USE` | 409 | Deleting a category products still use (D-80) | `{ productCount }` |
| `DUPLICATE_CATEGORY` | 409 | Category name already exists (D-80) | — |
| `CURRENCY_LOCKED` | 409 | Currency change after the first order (D-83) | — |
| `INVOICE_NUMBER_TOO_LOW` | 409 | `invoice.nextNumber` below the next unissued number (D-83) | `{ min }` |
| `STALE_VERSION` | 409 | `version` mismatch | `{ current }` |
| `WISHLIST_CLAIMED` | 409 | Already loaded by staff | `{ claimedBy, claimedAt, orderId? }` |
| `INVITE_INVALID` | 410 | Token unknown, or the wrong purpose | — |
| `INVITE_USED` | 410 | Token already used (D-59) | — |
| `INVITE_EXPIRED` | 410 | Token past expiry | — |
| `WISHLIST_EXPIRED` | 410 | Past TTL | — |
| `PAIRING_CODE_INVALID` | 400 | Wrong or expired pairing code | — |
| `PRODUCT_NOT_SELLABLE` / `PRODUCT_NOT_RENTABLE` | 400 | Mode mismatch on line | `{ lineIndex }` |
| `PAYMENT_METHOD_INVALID` | 400 | Method not in settings | — |
| `PAYMENT_EXCEEDS_BALANCE` | 400 | Overpayment (if disallowed) | `{ balanceDue }` |
| `REFUND_EXCEEDS_PAID` | 400 | Refund > net paid | `{ refundable }` |
| `DEPOSIT_REFUND_EXCEEDS_HELD` | 400 | Refund > deposit held | `{ held }` |
| `RATE_LIMITED` | 429 | Login, setup, pairing, wishlist code lookups, kiosk exit PIN (5 wrong → 60 s) | `{ retryAfterSec }` |
| `INTERNAL` | 500 | Unexpected | `{ requestId }` |

## 3. Endpoints

Auth column: **Pub** public · **S** Staff · **A** Admin · **S/A** either · **D** kiosk device · **D/A** device or Admin preview.

### 3.1 Setup, auth, invites
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/setup/status` | Pub | — | `{ needsSetup: boolean }` | — |
| POST | `/api/setup` | Pub | `SetupInput` | `{ user: UserDTO }` (then sign in) | `SETUP_NOT_AVAILABLE`, `SETUP_TOKEN_INVALID`, `VALIDATION_FAILED`, `RATE_LIMITED` |
| POST | `/api/auth/callback/credentials` | Pub | NextAuth `{ email, password }` | session cookie | NextAuth `CredentialsSignin` (same for unknown user, wrong password and deactivated user), `RATE_LIMITED` via a custom `CredentialsSignin` code |
| GET | `/api/auth/session` | Pub | — | `{ user: { id, name, role } } \| {}` | — |
| POST | `/api/auth/signout` | S/A | — | — | — |
| GET | `/api/invites/[token]` | Pub | — | `{ email, name, purpose: 'invite'\|'reset', expiresAt }` | `INVITE_INVALID`, `INVITE_EXPIRED` |
| POST | `/api/invites/[token]/accept` | Pub | `AcceptInviteInput` (invite) or `ResetPasswordInput` (reset) | `{ user: UserDTO }` | `INVITE_INVALID`, `INVITE_USED`, `INVITE_EXPIRED`, `VALIDATION_FAILED` |
| POST | `/api/password-reset` | Pub | `ForgotPasswordInput` | `202` always (no enumeration); emails a reset link if the account is active | `RATE_LIMITED`, `VALIDATION_FAILED` |

### 3.2 Users (staff management)
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/users` | A | `?status&role` + Page | `Paged<UserDTO>` | — |
| GET | `/api/users/directory` | S/A | — | `{ users: StaffDirectoryEntry[] }`: **active** users only, `{ id, name, role }`, by name; never email or invite data (D-208). Feeds the POS "Closed by" picker | — |
| POST | `/api/users` | A | `InviteUserInput` (`name`, `email`, `phone` with country code, `role`; D-322) | `{ user: UserDTO, invite: { url, expiresAt, whatsapp } }` (invite email sent and, when set up, a WhatsApp message, D-320; the link is returned once, D-79) | `DUPLICATE_EMAIL` |
| PATCH | `/api/users/[id]` | A | `UpdateUserInput` | `{ user: UserDTO }` | `LAST_ADMIN`, `SELF_CHANGE_NOT_ALLOWED`, `INVALID_TRANSITION` (activate an invited user), `NOT_FOUND` |
| DELETE | `/api/users/[id]` | A | — (step-up) | `204`: an invite is removed; a former team member's details are erased, the name kept for history (D-321) | `SELF_CHANGE_NOT_ALLOWED`, `LAST_ADMIN`, `NOT_FOUND` |
| POST | `/api/users/[id]/invite` | A | `{ purpose: 'invite'\|'reset' }` | `{ url, expiresAt }` (rotates the token, sends the email, D-79) | `INVALID_TRANSITION` (invite for an active user, reset for a non-active one), `NOT_FOUND` |
| DELETE | `/api/users/[id]/invite` | A | — | `204` (user stays `invited`, no live link, D-82) | `NOT_FOUND` |

### 3.3 Kiosk devices
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/devices` | A | — | `{ items: DeviceDTO[] }` | — |
| POST | `/api/devices` | A | `{ name: string }` | `{ device: DeviceDTO, pairingCode: string /*8 digits*/, expiresAt }` | — |
| DELETE | `/api/devices/[id]` | A | — | `204` (revoke) | `NOT_FOUND` |
| POST | `/api/devices/pair` | Pub | `{ pairingCode: string }` | `{ device: { id, name } }` + sets `tbv_device` | `PAIRING_CODE_INVALID`, `RATE_LIMITED` |

### 3.4 Products, barcodes, availability
> **Built in B3 (2026-11-17).** The live contract is `docs/backend/api-contract.md` §3 B3. Changes from this table: uploads are `POST /api/uploads/presign` → a signed POST to Cloudinary (D-378) → `POST /api/uploads/[uploadId]/complete` (no multipart, D-238); `PATCH` also takes `If-Match: "<version>"` and `GET` returns it as `ETag` (D-283); new `DELETE /api/products/[id]` (archive, or `?hard=true` → `PRODUCT_IN_USE`; Admin + step-up, D-286) and `GET /api/products/labels?ids=` (D-287); `POST /api/barcodes` and `POST /api/labels` stay dropped.

| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/products` | S/A | `?q` (name, SKU or barcode) `&category&mode=rent\|sale&status&size&colour` `&availableFrom&availableTo` (DateOnly pair: active rentable products free on every day of `[from, to + the product's buffer]`, D-101) `&ids` (comma-separated, D-104) + Page | `Paged<ProductDTO>` (cost omitted for S), sorted by name | — |
| GET | `/api/products/facets` | S/A | — | `{ sizes: string[], colours: string[] }` (D-101) | — |
| POST | `/api/products` | A | `ProductCreateInput` | `{ product: ProductDTO }` | `DUPLICATE_SKU`, `DUPLICATE_BARCODE`, `VALIDATION_FAILED` |
| GET | `/api/products/[id]` | S/A | — | `{ product: ProductDTO }` | `NOT_FOUND` |
| PATCH | `/api/products/[id]` | A (S: `status=out_of_service` + `reason` only) | `ProductUpdateInput` (`null` clears an optional field, D-114) | `{ product: ProductDTO }` | `STALE_VERSION`, `DUPLICATE_SKU`, `DUPLICATE_BARCODE`, `STOCK_BELOW_BOOKED`, `PRODUCTS_HAVE_BOOKINGS`, `FORBIDDEN` |
| POST | `/api/products/bulk` | A | `ProductBulkInput` `{ ids (≤500), action: activate\|deactivate\|set_category, category?, confirmFutureBookings? }` (D-100) | `{ updated, skipped: [{ id, name, reason }] }` | `PRODUCTS_HAVE_BOOKINGS`, `NOT_FOUND` (category), `VALIDATION_FAILED` |
| GET | `/api/products/by-barcode/[code]` | S/A | — | `{ product: ProductDTO }` | `UNKNOWN_BARCODE` |
| ~~POST~~ | ~~`/api/uploads/product-images`~~ **replaced in B3 by presign + complete** | A | multipart `file` (jpg/png/webp, ≤ 5 MB). Replaces `/api/products/[id]/images`: a new product has no id yet (D-103). | `{ image: { url } }` (the form saves it in `images[]` with its alt text) | `VALIDATION_FAILED` |
| GET | `/api/products/[id]/availability` | S/A | `?from&to` (DateOnly) | `{ from, to, today, stockQty, usableQty, windows: [{ bookingId, bookingNumber /*D-193*/, customerName, status, qty, startDate, endDate, blockedFrom, blockedUntil, bufferDays }], freeByDay: { [date]: number } }`. Blocking windows overlapping the range; `blockedUntil` is effective (an overdue item blocks to today + buffer, D-89). Extra window fields are additive (D-113). | `NOT_FOUND`, `VALIDATION_FAILED` |
| POST | `/api/availability/check` | S/A | `AvailabilityCheckInput` (rental **and sale** lines, checked in cart order, D-121) | `{ ok, today, lines: [{ lineIndex, type, productId, requestedQty, startDate?, endDate?, availableQty, usableQty, status: available\|last_one\|unavailable\|product_unavailable, reason?, blockedFrom?, blockedUntil?, bufferDays?, conflicts, nextAvailableStart? }] }` (advisory, no lock) | `VALIDATION_FAILED` |
| POST | `/api/barcodes` | A | `{ symbology?: 'CODE128' }` | `{ code: string }` (unique, not reserved) | — |
| POST | `/api/labels` | S/A | `{ items: [{ productId, copies }], layout: string }` | `application/pdf`. Optional: the labels page prints from the browser instead (D-112). | `NOT_FOUND` |
| GET | `/api/categories` | S/A | — | `{ items: CategoryDTO[] }` (D-80) | — |
| POST | `/api/categories` | A | `CategoryInput` | `{ category: CategoryDTO }` | `DUPLICATE_CATEGORY`, `VALIDATION_FAILED` |
| PATCH | `/api/categories/[id]` | A | `CategoryInput` | `{ category: CategoryDTO }` | `DUPLICATE_CATEGORY`, `NOT_FOUND` |
| DELETE | `/api/categories/[id]` | A | — | `204` | `CATEGORY_IN_USE`, `NOT_FOUND` |

### 3.5 Customers
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/customers` | S/A | `?q` (name, phone, email) `&filter=upcoming\|out\|balance_due\|deposit_held\|no_bookings` (D-155) + Page | `Paged<CustomerListItem>` (CustomerDTO + bookingCount, nextDate, hasItemOut, balanceDue, depositHeld, lastVisitAt, duplicateCount) | — |
| POST | `/api/customers` | S/A | `CustomerCreateInput` (name, phone, email?, measurements?, notes?, D-125) | `{ customer }` | `VALIDATION_FAILED`, `DUPLICATE_PHONE` |
| GET | `/api/customers/[id]` | S/A | — | `CustomerProfile { customer, createdAt, measurementHistory, idProofs (metadata only), orders: OrderSummary[], bookings: BookingSummary[], totalSpend, depositHeld, balanceDue }` (D-152, D-153, D-155) | `NOT_FOUND` |
| PATCH | `/api/customers/[id]` | S/A | `CustomerUpdateInput` (`customerUpdateSchema`: name, phone, email, notes, `measurements { …cm, measuredOn }` adds an entry, D-152) | `CustomerProfile` | `NOT_FOUND`, `DUPLICATE_PHONE`, `VALIDATION_FAILED` |
| GET | `/api/customers/[id]/duplicates` | S/A | — | `{ items: [{ customer, matchedOn: ('phone'\|'email')[], bookingCount }] }` (same last 10 phone digits or email, D-156) | `NOT_FOUND` |
| POST | `/api/customers/[id]/id-proofs` | S/A | multipart `file` (JPG/PNG/WebP/PDF ≤ 5 MB) + `kind` (D-153) | `{ idProof: IdProofDTO }`; stored privately | `VALIDATION_FAILED`, `NOT_FOUND` |
| GET | `/api/customers/[id]/id-proofs/[proofId]` | S/A | — | `{ url, expiresAt }` (signed, 5 min; each view audited) | `NOT_FOUND` |
| DELETE | `/api/customers/[id]/id-proofs/[proofId]` | A | — | `204` (audited) | `NOT_FOUND` |
| POST | `/api/customers/[id]/merge` | A | `{ intoId: ObjectId }` | `{ customer }` | `NOT_FOUND` |
| DELETE | `/api/customers/[id]` | A | — | `204`. Anonymises if the customer has orders. | `NOT_FOUND` |

### 3.6 Orders, checkout, payments
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| POST | `/api/orders/quote` | S/A | `CheckoutInput` (without payments) | `{ totals, depositDue, perLine: [{ rentalDays, lineTotal, tax }], availability }` | `BOOKING_CONFLICT`, `STOCK_INSUFFICIENT`, `PRODUCT_UNAVAILABLE` |
| POST | `/api/orders` | S/A | `CheckoutInput` (`bookingCreateSchema`, D-120) + `Idempotency-Key` | `CheckoutResult { sale?: { order, invoiceNumber, payments }, rental?: { order, booking, bookingNumber, payments, receipt? } }` (D-191): a mixed cart makes a **sale order** (TBV-…, paid in full) and a **rental order** with one booking (BK-…) in one transaction under one key; both or neither. The rental's money in gets one `ReceiptDTO` (RCP-…, D-192). One booking holds every rental line (D-119). Re-prices with `src/lib/pricing.ts` (D-122) and re-runs the availability check in the transaction. | `BOOKING_CONFLICT`, `STOCK_INSUFFICIENT`, `PRODUCT_UNAVAILABLE`, `BACKDATE_NOT_ALLOWED`, `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE`, `PRODUCT_NOT_SELLABLE`, `PRODUCT_NOT_RENTABLE`, `FORBIDDEN` (discount over the Staff limit, D-124), `VALIDATION_FAILED` (sale not paid in full, advance below `minAdvanceBp`, `salesStaffId` not an active user) |

`CheckoutInput.salesStaffId?` (D-207): the optional "Closed by" for staff sales, an active user id. Stored on both orders of a mixed cart and returned as `OrderDTO.salesStaff`; absent = not assigned (never defaulted to the cashier).
| GET | `/api/orders` | S/A | `?from&to&createdBy&status&kind&q` (q: invoice number or customer name, D-76; `kind=sale|rental`, D-212) + Page, newest first | `Paged<OrderSummary>` | — |
| GET | `/api/orders/[id]` | S/A | — | `{ order: OrderDTO, payments: PaymentDTO[], bookings: BookingSummary[] }` | `NOT_FOUND` |
| GET | `/api/orders/[id]/invoice` | S/A | `?format=a4\|thermal` (default a4) `&bookingId?` (a rental order's booking) `&copy=customer\|store` | `application/pdf`: headless Chrome renders the print preview page (`/admin/bookings/[id]/invoice?format=…`, or the sale invoice) with `preferCSSPageSize` once `[data-print-ready]` is set (D-199). The client opens `orders.invoiceUrl()`; it never fetches the PDF. | `NOT_FOUND` |
| POST | `/api/orders/[id]/email` | S/A | `{ to?: string, receiptId?: string, document?: 'invoice' }` (defaults to the customer's email). A sale order sends its invoice; a rental order sends receipt `receiptId`, the full rental invoice with `document: 'invoice'` (D-199), or the booking slip. Body: the `invoice` email template (§3.10) with the PDF attached | `{ queued: true, to }` | `VALIDATION_FAILED` (no address, unknown document) |
| POST | `/api/orders/[id]/payments` | S/A | `PaymentInput` + `bookingId?` (`orderPaymentSchema`, D-150) + `Idempotency-Key` | `{ payment, balanceDue, receipt? }` (the booking's when `bookingId` is set, or when the order is a rental order; a deposit pays the deposit due; money in on a booking issues a receipt, D-192) | `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE { balanceDue }`, `INVALID_TRANSITION` (cancelled booking) |
| POST | `/api/orders/[id]/refunds` | A | `RefundInput` (`refundSchema`: + `kind: refund\|deposit_refund`, `bookingId?`, D-150) + `Idempotency-Key` | `{ payment, order }` | `REFUND_EXCEEDS_PAID { refundable }`, `DEPOSIT_REFUND_EXCEEDS_HELD { held }` |
| POST | `/api/orders/[id]/void` | A | `{ reason: string }` | `{ order }` (cancels its reserved bookings) | `INVALID_TRANSITION` |

### 3.7 Bookings
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/bookings` | S/A | `?status&due=pickup_today\|return_today\|overdue&from&to&productId&customerId&q` (q: invoice, customer name or phone, D-76) `&period=current\|past` (D-105: current = reserved, picked up or in cleaning, soonest start first; past = completed or cancelled) + Page, newest first | `Paged<BookingSummary>` | — |
| GET | `/api/bookings/counts` | S/A | the list's filters without `status`/`period` (D-157) | `{ all, reserved, picked_up, returned, completed, cancelled }` | — |
| GET | `/api/bookings/[id]` | S/A | — | `BookingDetailResponse { booking: BookingDTO, payments, returns: ReturnRecordDTO[], audit: AuditDTO[] (oldest first, incl. its payments), collisions: [{ productId, productName, booking: BookingSummary, day }] }` (collisions additive, E3/E5, D-161). Every action below returns this shape too. | `NOT_FOUND` |
| PATCH | `/api/bookings/[id]` | S/A | `{ notes }` (`bookingNotesSchema`, D-148). Date edits (T2, `BookingDatesInput`) not built yet. | detail | `NOT_FOUND`, `VALIDATION_FAILED` |
| POST | `/api/bookings/[id]/pickup` | S/A | `PickupInput` (`pickupSchema`: `checklist.idChecked` required true, D-145; payments rental/deposit; `overrideBalance` + `overrideReason` Admin only; `photos`) + `Idempotency-Key` | detail | `INVALID_TRANSITION`, `PICKUP_BALANCE_DUE { balanceDue, depositDue }`, `PICKUP_TOO_EARLY { earliest }`, `FORBIDDEN` (override by S, D-143), `PAYMENT_EXCEEDS_BALANCE`, `PAYMENT_METHOD_INVALID` |
| POST | `/api/bookings/[id]/return` | S/A | `ReturnInput` (`returnSchema`: conditions good/needs_repair/damaged/lost, D-146; `lateFeeOverride { amount, reason }` Admin only; `depositRefund`; `adjustReason` when the refund ≠ suggestion; `backdateReason` when `returnDate` < today, Admin only) + `Idempotency-Key` | `ReturnResult` = detail + `quote` + `nextBookingConflicts` (+ `receipt` when money was collected). Charges = unpaid rent (`quote.rentDue`, D-196) + late fees + damage; the deposit offset and money collected pay them in that order; collected ≤ `quote.owed`. With `dryRun: true`, nothing is written and `{ quote: ReturnQuote }` comes back. | `INVALID_TRANSITION`, `DEPOSIT_REFUND_EXCEEDS_HELD { held }`, `FORBIDDEN` (fee waiver or earlier day by S), `VALIDATION_FAILED` (no reason), `PAYMENT_EXCEEDS_BALANCE` |
| POST | `/api/bookings/[id]/extend` | S/A | `ExtendInput` (`extendSchema`) + `Idempotency-Key` | detail + `quote: ExtendQuote { newEndDate, extraDays, fee, perLine }` (+ `receipt` when a fee was paid, D-192). `dryRun: true` → `{ quote }`. | `INVALID_TRANSITION`, `BOOKING_CONFLICT { lines: [{ lineIndex, productName, conflicts: [{ …, bookingNumber, customerName, startDate }] }], latestEnd, currentEnd, requestedEnd }` (D-160), `VALIDATION_FAILED` (not after the current end) |
| POST | `/api/bookings/[id]/cancel` | S/A | `CancelInput` (`cancelSchema`) + `Idempotency-Key` | detail | `INVALID_TRANSITION`, `FORBIDDEN` (S after the start day, D-144), `REFUND_EXCEEDS_PAID`, `DEPOSIT_REFUND_EXCEEDS_HELD` |
| POST | `/api/bookings/[id]/complete` | S/A | `{ note?: string }` (required when cleaning ends early, D-149) | detail | `INVALID_TRANSITION`, `VALIDATION_FAILED` |
| POST | `/api/uploads/booking-photos` | S/A | multipart `file` (JPG/PNG/WebP ≤ 5 MB, D-159) | `{ image: { url } }` (private) | `VALIDATION_FAILED` |
| ~~GET~~ | ~~`/api/calendar`~~ | — | — | **Removed (D-213)** with the bookings timeline view, its only user. Per-product windows stay on `GET /api/products/[id]/availability`; the bookings calendar uses `GET /api/bookings`. | — |

### 3.8 Wishlists and kiosk
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/kiosk/settings` | D/A | — | `KioskSettings { storeName, locale, timezone, currency, currencyMinorDigits, showPrices, idleSeconds, wishlistTtlHours }` (D-169) | `DEVICE_REVOKED` |
| GET | `/api/kiosk/catalogue` | D/A | `KioskCatalogueQuery` (`kioskCatalogueQuerySchema`): `?q&category&mode&colour&size&tag` (lists comma-separated) `&priceMin&priceMax` (`priceMin <= price < priceMax`, on the price for `mode`, either price without one; ignored when prices are hidden) `&sort=newest\|price_asc\|price_desc\|name` + Page (D-165) | `Paged<KioskProductDTO>`: active, `showOnKiosk`, `usableQty > 0` | `DEVICE_REVOKED` |
| GET | `/api/kiosk/facets` | D/A | — | `KioskFacets { categories: [{ id, name, count }], colours, sizes, tags, price?: { min, max } }` from kiosk-visible products (D-165) | `DEVICE_REVOKED` |
| GET | `/api/kiosk/featured` | D/A | — | `{ items: KioskProductDTO[] }`: up to 6 `featured` products with a photo, else the newest with a photo (D-171) | `DEVICE_REVOKED` |
| GET | `/api/kiosk/products/[id]` | D/A | — | `{ product: KioskProductDTO }` | `NOT_FOUND` (also inactive or hidden), `DEVICE_REVOKED` |
| GET | `/api/kiosk/products/[id]/availability` | D/A | `?from&to` (`kioskAvailabilityQuerySchema`): from ≥ today, ≤ 30 days, within 2 years | `KioskAvailability { from, to, status: 'free'\|'booked'\|'not_rentable' }`: one unit free on every day of `[from, to + buffer]`, the checkout rule. Nothing else about bookings (D-166) | `VALIDATION_FAILED`, `NOT_FOUND`, `DEVICE_REVOKED` |
| POST | `/api/kiosk/wishlists` | D | `WishlistCreateInput` (`wishlistCreateSchema`, D-184, D-185) + `Idempotency-Key` | `{ code, qrPayload: 'TBV-WL:<code>', expiresAt }`; `createdAt` = server time (queue order, D-188) | `VALIDATION_FAILED` (`details.unavailableProductIds` when items are gone or not offered in the chosen mode; past `eventDate`), `DEVICE_REVOKED` |
| POST | `/api/kiosk/exit` | D/A | `{ pin }` (`kioskExitSchema`) | `{ ok: true }`. Audited `kiosk.exit` (device, success or not) | `INVALID_PIN { attemptsLeft }`, `RATE_LIMITED { retryAfterSec }`, `DEVICE_REVOKED` |
| GET | `/api/wishlists?status=open` | S/A | — | `{ items: WishlistQueueEntry[] }` in send order: `{ code, position, customerName, phone, createdAt, expiresAt, eventDate?, itemCount, thumbs (≤ 3), sameNumberCount, contested: [{ productId, productName, earlier: { code, customerName, createdAt } }] }` (D-186, D-188) | — |
| GET | `/api/wishlists/[code]` | S/A | — | `{ wishlist: { code, customerName, phone /*D-184*/, eventDate?, createdAt, expiresAt, status: open\|claimed\|dismissed\|expired }, items: [{ product: ProductDTO, mode /*D-185*/, available, reason?, note?, wantedEarlierBy? /*D-188*/ }] }` | `WISHLIST_NOT_FOUND`, `WISHLIST_EXPIRED`, `RATE_LIMITED` |
| POST | `/api/wishlists/[code]/claim` | S/A | — | `{ wishlistId }`. Atomic `open → claimed` | `WISHLIST_CLAIMED`, `WISHLIST_EXPIRED`, `INVALID_TRANSITION` (dismissed) |
| POST | `/api/wishlists/[code]/dismiss` | S/A | — | 204. `open → dismissed` (customer left); audited `wishlist.dismiss` (D-186) | `INVALID_TRANSITION`, `WISHLIST_EXPIRED` |

### 3.9 Settings, dashboard, reports, audit, health
| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/api/settings` | A (S: POS subset) | — | `StoreSettingsDTO` (`version` included) | — |
| PATCH | `/api/settings` | A | `StoreSettingsUpdateInput` (any top-level sections + `version`) | `StoreSettingsDTO` | `STALE_VERSION`, `VALIDATION_FAILED`, `CURRENCY_LOCKED`, `INVOICE_NUMBER_TOO_LOW` |
| GET | `/api/settings/pos` | S/A | — | `PosSettings` (D-127): profile for the receipt, currency, tax, payment methods, rental rules incl. `minAdvanceBp`, `staffMaxDiscountPercent`, `invoicePrefix`, terms | — |
| GET | `/api/settings/public` | Pub | — | `{ storeName, currency, currencyMinorDigits, timezone, locale, termsVersion }` | — |
| GET | `/api/dashboard` | S/A | — | `DashboardDTO` (§5, D-77): `{ asOf, today, tomorrow, kpis, schedule: { today, tomorrow }, alerts }`. Money fields omitted for S (OQ-18). | — |
| GET | `/api/reports/revenue` | A | Range (below) `&compare&group=day\|week\|month` | `RevenueReport { from, to, group, rows: [{ day, until?, sales, rentals }], totals: { sales, rentals, total }, comparison?: { from, to, rows, totals } }` (D-78, D-203). Weeks start on Monday; a bucket cut by the period's edge keeps only its days. | `VALIDATION_FAILED` |
| GET | `/api/reports/items` | A | Range `&compare` | `ItemsReport { from, to, rows: ItemReportRow[], categories: CategoryReportRow[], totals: { rentals, rentalRevenue, unitsSold, saleRevenue, utilisationBp }, comparison?: { from, to, totals } }`: per product, rentals starting in the period and their snapshot value, rented unit-days, available unit-days, utilisation (bp), units sold and sales after discount (D-203) | `VALIDATION_FAILED` |
| GET | `/api/reports/balances` | A | — | `BalancesReport { asOf, balances: BookingSummary[] (balanceDue > 0), deposits: BookingSummary[] (depositHeld > 0), totals: { balanceDue, withBalance, depositHeld, withDeposit } }`, as of today; cancelled bookings excluded | — |
| GET | `/api/reports/overdue` | A | Range `&compare` | `OverdueReport { from, to, today, overdue: [{ booking: BookingSummary, dueDate, daysLate, lateFeeSoFar }], lateFees: { collected, fromDeposit, charged, lateReturns }, comparison?: { from, to, lateFees } }` | `VALIDATION_FAILED` |
| GET | `/api/reports/staff` | A | Range `&compare` | `StaffReport { from, to, rows: [{ userId, name, role, status, saleOrders, rentalOrders, ordersHandled, pickups, returns, takenIn, previousOrders?, closedOrders, closedSales, closedRentals, closedValue, avgClosedValue, closedShareBp, previousClosedValue? }], totals: { ordersHandled, pickups, returns, takenIn, closedOrders, closedValue, unassignedOrders, unassignedValue }, comparison? }`. Rows best closer first (closedValue, then closedOrders); closed figures count non-void orders created in the period by `salesStaffId`, valued at the checkout total (D-207) | `VALIDATION_FAILED` |
| GET | `/api/reports/[report]?…&format=csv` | A | as the JSON form | `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="<report>-<from>-to-<to>.csv"`; columns from `src/lib/report-csv.ts` (D-204) | `VALIDATION_FAILED` |

**Report range** (D-203, `src/lib/reports.ts`): one of `?preset=7d|30d|90d|this_month|last_month|this_year|12m`, `?from&to` (DateOnly, from ≤ to, ≤ 731 days) or `?days=N` (the N store-local days ending today, D-93). The server resolves presets against its own store-local today. `compare=previous` (the same number of days just before; the default in the UI), `last_year` (same dates a year earlier, 29 Feb → 28 Feb) or `none` (default for the API).
| GET | `/api/audit` | A | `?entity&entityId&actorId&action&from&to` + Page | `Paged<AuditDTO>` | — |
| GET | `/api/health` | Pub | — | `{ ok: true, time }`, used by POS offline detection | — |

### 3.10 Emails (Phase 9, D-200)
Bodies are pure functions in `src/lib/email/templates.ts` (`renderEmail(key, data, ctx)` → `{ subject, preheader, html, text }`); send `html` and `text` together (Resend or Nodemailer) from `StoreSettings.emailSender`.

| Method | Path | Auth | Request | Response | Errors |
|---|---|---|---|---|---|
| POST | `/api/emails/test` | A | `{ template: EmailTemplateKey, to: email }` | `{ queued: true, to }`: the template with sample data (`src/lib/email/samples.ts`) and this store's settings, subject prefixed "[Test]" | `VALIDATION_FAILED`, `FORBIDDEN`, `RATE_LIMITED` (10 an hour) |

| Template | Sent | To whom | Data from |
|---|---|---|---|
| `booking-confirmation` | after a checkout that made a booking | the booking's customer, if they have an email | booking, rental order, receipt |
| `pickup-reminder` | daily job, 2 days before the start, status `reserved` | customer | booking |
| `return-reminder` | daily job, the day before the end, status `picked_up` | customer | booking, `rental.lateFee` |
| `overdue-notice` | daily job, once, the day after the end if still `picked_up` | customer | booking, late fee so far (`lateFeeFor`) |
| `thank-you` | daily job, the day after a return (or after a sale with a customer email) | customer | booking or order, `emailSender.reviewUrl` |
| `invoice` | `POST /api/orders/[id]/email` | as given | the document, PDF attached |
| `booking-cancellation` | after `POST /api/bookings/[id]/cancel` | customer | booking, refunds |
| `staff-invite` | `POST /api/users`, `POST /api/users/[id]/invite` (invite) | the invitee | user, invite link |
| `password-reset` | `POST /api/password-reset`, `POST /api/users/[id]/invite` (reset) | the user | reset link (1 h) |

The daily job runs at 09:00 store time and records each send in an `EmailLog` (`{ kind, bookingId?, orderId?, userId?, to, sentAt, providerId, status }`, unique on kind + booking) so nothing goes twice.

## 4. Request schemas (Zod sketches)

`src/validators/booking.ts` (`bookingCreateSchema`, `cartLineSchema`, `paymentInputSchema`, `availabilityCheckSchema`) and `src/validators/customer.ts` (`customerCreateSchema`) were still absent in Phase 5, so they were written from these sketches (D-120, D-125); reconcile with the Phase 1 versions if they land. `src/validators/product.ts` was still absent in Phase 3, so it was written from this contract (D-99); reconcile it with the Phase 1 version if that lands.

```ts
// auth: implemented in src/validators/auth.ts (password policy in src/validators/password.ts, D-60)
LoginInput          = { email, password }
SetupInput          = { setupToken (≥16), storeName, name, email, password, confirm }
AcceptInviteInput   = { name, password, confirm }
ForgotPasswordInput = { email }
ResetPasswordInput  = { password, confirm }
InviteUserInput   = z.object({ name: z.string().min(1), email: z.string().email(), role: z.enum(['admin','staff']) });
UpdateUserInput   = z.object({ role: z.enum(['admin','staff']).optional(), status: z.enum(['active','deactivated']).optional(), name: z.string().optional() });
// implemented in src/validators/user.ts (inviteUserSchema, updateUserSchema, sendInviteSchema)
CategoryInput     = { name }   // src/validators/category.ts

// products: implemented in src/validators/product.ts (D-99), from this sketch plus:
//   sku (2–32 A–Z 0–9 -, upper-cased, unique), costPrice?, description?, images[{ url, alt (required) }] (first = primary, D-102),
//   barcode 4–48 of A–Z 0–9 . - (upper-cased), stockQty 1 when tracking = 'unique', bufferDays 0–30 (undefined = store default).
ProductCreateInput = productCreateSchema   // name, sku, category, description?, barcode, tracking, stockQty, sellable, rentable,
                                           // salePrice?, rentalPrice?, rentalPriceUnit, depositAmount?, costPrice?, bufferDays?,
                                           // size?, colour?, images, showOnKiosk; refines: rent or sale, price for each mode
ProductUpdateInput = productUpdateSchema   // any subset + version, status?, reason?, confirmFutureBookings?; null clears
                                           // description, salePrice, rentalPrice, depositAmount, costPrice, bufferDays, size, colour
ProductBulkInput   = productBulkSchema     // { ids, action, category?, confirmFutureBookings? } (D-100)

AvailabilityCheckInput = z.object({ excludeBookingId: ObjectId.optional(),
  lines: z.array(z.object({ productId: ObjectId, qty: z.number().int().min(1), startDate: DateOnly, endDate: DateOnly })) });

// checkout
CartLine = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sale'),   productId: ObjectId, qty: z.number().int().min(1), discount: Money.default(0) }),
  z.object({ type: z.literal('rental'), productId: ObjectId, qty: z.number().int().min(1), startDate: DateOnly, endDate: DateOnly, discount: Money.default(0) }),
]);
PaymentInput = z.object({ kind: z.enum(['sale','rental','deposit','late_fee','damage_charge','extension_fee']), method: z.string(), amount: Money.positive(), reference: z.string().optional() });
CheckoutInput = z.object({
  customerId: ObjectId.optional(),             // required by refine if any rental line
  lines: z.array(CartLine).min(1),
  payments: z.array(PaymentInput).default([]),
  wishlistCode: z.string().length(6).optional(),
  termsAccepted: z.boolean(),                  // required true if any rental line
  backdateReason: z.string().optional(),       // Admin only, required if any start < today
  note: z.string().max(500).optional(),
});
RefundInput = z.object({ amount: Money.positive(), method: z.string(), reason: z.string().min(3), lines: z.array(z.object({ lineIndex: z.number().int(), qty: z.number().int() })).optional() });

// bookings: implemented in src/validators/booking.ts (Phase 7): bookingNotesSchema, pickupSchema, returnSchema
// (conditions per D-146), extendSchema, cancelSchema, completeSchema, orderPaymentSchema, refundSchema. Constants
// for screens are in src/lib/booking-constants.ts (zod-free). The sketches below are the originals.
BookingDatesInput = z.object({ startDate: DateOnly, endDate: DateOnly, reason: z.string().optional() });
PickupInput  = z.object({ payments: z.array(PaymentInput).default([]), checklist: z.record(z.boolean()).default({}), overrideBalance: z.boolean().default(false), note: z.string().optional() });
ReturnInput  = z.object({
  dryRun: z.boolean().default(false), returnDate: DateOnly,        // defaults to store-local today in UI
  lines: z.array(z.object({ lineIndex: z.number().int(), condition: z.enum(['good','needs_cleaning','damaged','lost']), damageNotes: z.string().optional(), damageCharge: Money.default(0), photos: z.array(z.string().url()).default([]) })).min(1),
  lateFeeOverride: Money.optional(),                              // Admin only
  depositRefund: z.object({ amount: Money, method: z.string() }).optional(),
  payments: z.array(PaymentInput).default([]),
});
ExtendInput  = z.object({ dryRun: z.boolean().default(false), newEndDate: DateOnly, payments: z.array(PaymentInput).default([]) });
CancelInput  = z.object({ reason: z.enum(['customer_request','no_show','store_error','other']), note: z.string().optional(),
  refunds: z.array(z.object({ kind: z.enum(['refund','deposit_refund']), amount: Money.positive(), method: z.string() })).default([]) });

// wishlist
// implemented in src/validators/kiosk.ts (D-167, D-184, D-185)
WishlistCreateInput = z.object({ customerName: z.string().min(1).max(80), phone: Phone,
  items: z.array(z.object({ productId: ObjectId, mode: z.enum(['rent','sale']), note: z.string().max(200).optional() })).min(1).max(30) /*unique*/,
  eventDate: DateOnly.optional() });

// settings: implemented in src/validators/settings.ts (D-83): storeSettingsSchema, storeSettingsUpdateSchema
// (any subset of top-level fields + version) and one schema per Settings tab.
```

## 5. Response DTOs (shapes)
```ts
UserDTO           { id, name, email, role, status, lastLoginAt?, invite?: { purpose, expiresAt } /*D-79*/, createdAt }
DeviceDTO         { id, name, pairedAt?, lastSeenAt?, revokedAt? }
ProductDTO        { id, name, sku /*D-99*/, category, description?, barcode, tracking, stockQty, usableQty, status, sellable, rentable,
                    salePrice?, rentalPrice?, rentalPriceUnit, depositAmount?, bufferDays?, size?, colour?, tags? /*D-164*/, images, showOnKiosk, featured? /*D-171*/, version, costPrice? /*A only*/ }
KioskProductDTO   { id, name, category, categoryName, description?, images: [{ url, alt, placeholder? /*D-168*/ }], size?, colour?, tags /*D-164*/, sellable, rentable,
                    salePrice?, rentalPrice? /*absent when StoreSettings.kiosk.showPrices is off, OQ-11, D-169*/, rentalPriceUnit }
CustomerDTO       { id, name, phone?, email?, notes?, measurements? /*cm, D-125*/, measuredOn? /*D-152*/ }
IdProofDTO        { id, kind, fileName, contentType, size, uploadedBy, uploadedAt }   /* never a URL, D-153 */
OrderDTO          { id, kind: 'sale' | 'rental' /*D-191*/, number /*TBV-… or BK-…*/, status, customer?, saleLines, bookingIds, totals, paid, balanceDue, depositHeld, createdBy, salesStaff? /*D-207*/, createdAt }
OrderSummary      { id, kind, number, customerName?, total, balanceDue, status, createdAt, bookingCount /*D-88*/, bookingId? /*rental order*/ }
CategoryDTO       { id, name, productCount }   /*D-80*/
BookingDTO        { id, orderId, bookingNumber /*D-193*/, customer, status, lines: [{ productId, name, qty, unitPrice, depositAmount, bufferDays, startDate, endDate, blockedFrom, blockedUntil, returnedAt?, outcome?,
                    priceUnit, rentalDays, lineTotal /*D-154*/, condition? }], extensions: [{ fromEnd, toEnd, at, fee, by }],
                    rentalTotal, extensionFees, lateFees, damageCharges, paid, depositDue, depositHeld, depositRefunded, balanceDue,
                    createdAt, pickedUpAt?, notes?, pickup?: { at, by, idChecked, idNote?, photos, note?, overrideReason? },
                    cancellation?: { at, by, reason, note? }, completedAt? }   /* Phase 7: balanceDue = rental + fees − paid */
BookingSummary    { id, bookingNumber, customerName, status, startDate, endDate, itemCount, overdueDays?,
                    orderId, customerId, customerPhone?, firstItemName, balanceDue, depositHeld, createdAt /*D-88*/ }
PaymentDTO        { id, kind, direction, amount, method, reference?, takenBy, at, receiptNumber? /*D-192*/ }
ReceiptDTO        { id, number /*RCP-…*/, bookingId, bookingNumber, at, takenBy, payments: PaymentDTO[], total }   /* one per payment event taking money in on a booking; BookingDetailResponse.receipts[], action responses' receipt? */
ReturnRecordDTO   { lineIndex, returnedAt, returnDate, condition, damageNotes?, photos, lateDays, lateFee, damageCharge, depositRefunded, processedBy }
AuditDTO          { at, actor: { type, id, name }, action, entity, entityId, before?, after?, reason? }
Paged<T>          { items: T[], page, pageSize, total }
RevenueReport, ItemsReport, BalancesReport, OverdueReport, StaffReport   /* §3.9, src/services/types.ts (D-203) */
DashboardDTO      { asOf, today, tomorrow,
                    kpis: { revenueToday? , depositsHeld? /*A only*/, activeRentals, itemsOut, pickupsToday, dueBackToday, returnedToday,
                            overdueReturns, itemsInCleaning, newBookingsThisWeek, newBookingsLastWeek },
                    schedule: { today: ScheduleItem[], tomorrow: ScheduleItem[] }, alerts: Alert[] }          /*D-77*/
ScheduleItem      { kind: 'pickup'|'return', done, booking: BookingSummary }
Alert             { id, kind: 'return_collision', booking, next, productName } | { id, kind: 'overdue', booking }
                  | { id, kind: 'balance_due', booking } | { id, kind: 'no_availability', product: { id, name, barcode, stockQty }, freeFrom? }   /*D-89*/
```

## 6. Mock strategy
| Item | Rule |
|---|---|
| Client | `src/services/` has one typed function per endpoint (`api.users.create(input)`), D-70. Each resource file holds the interface and the live `fetch` implementation; mocks are in `src/services/mock/`. Screens import `api` from `@/services` and never call `fetch` directly. |
| Switch | `NEXT_PUBLIC_API_MODE=mock\|live`. Mock mode resolves against `src/services/mock/` (in-memory fixtures + latency). During integration `NEXT_PUBLIC_API_LIVE=settings,categories,…` puts single services (and `auth`) live (D-216); order and checks: `docs/handoff/backend-integration.md` §7. |
| Scenarios | Mock mode reads `?scenario=conflict\|empty\|error\|offline\|slow` (comma-separated), so every screen state in [screen-inventory.md](screen-inventory.md) can be designed and tested. Errors are thrown as `ApiError` (D-71). |
| Availability in mocks | Mocks call the same pure functions in `src/lib/availability.ts`, which must not import Mongoose. Re-check this. |
| Swap order | A real handler replaces a mock per resource when its phase lands. Contract tests run the same Zod schemas against both. |
