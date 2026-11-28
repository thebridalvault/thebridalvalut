# Schema Gaps and Risks

> **Superseded for backend work by [docs/backend/data-model.md](../backend/data-model.md) (D-229, 2026-11-17).** Kept for the phase notes it was built from.

> **Status: Unverified (spec only).** The Phase 1 files (`src/models/*`, `src/validators/*`, `src/lib/*`) were **not present** in the repository when this audit was written (2026-11-08). Every finding below is checked against the Project Context description, not against code. Each row has a **Re-check** step to run once the code lands.

## 1. What the spec says exists

| File | Assumed contents (from Project Context) |
|---|---|
| `models/Product.ts` | Product with price (minor units), barcode, rent/sell flags, quantity (assumed) |
| `models/Customer.ts` | Customer contact record |
| `models/Booking.ts` | Rental booking with dates, `blockedFrom`, `blockedUntil`, status (`reserved`, `picked_up`, `returned`, + non-blocking statuses) |
| `validators/*.ts` | Zod schemas for the three models |
| `lib/constants.ts` | Status enums, buffer default |
| `lib/dates.ts` | Whole-day UTC helpers |
| `lib/availability.ts` | Overlap rule `existing.blockedFrom <= req.blockedUntil AND existing.blockedUntil >= req.blockedFrom` for blocking statuses |

## 2. Suspected gaps (from the brief)

| # | Gap | Verdict | Why it matters | Re-check |
|---|---|---|---|---|
| G1 | No **User** model (role, active, invite status) | **Confirmed (spec)** | NextAuth needs a user store. Deactivation and invites have nowhere to live. | `ls src/models/User.ts` |
| G2 | No **Wishlist** entity | **Confirmed (spec)** | The kiosk and POS are different devices, so the list must live on the server with a short code or QR. | grep `Wishlist` in `src/` |
| G3 | No **Payment** records | **Confirmed (spec)** | Partial payments, deposit in and out, refunds, late and damage fees can't be reconciled without them. | grep `Payment` / `payments` in `Booking.ts` |
| G4 | No **StoreSettings** | **Confirmed (spec)** | Currency, tax, buffer, invoice prefix and T&Cs would end up hard-coded. | grep `Settings` |
| G5 | No **AuditLog** | **Confirmed (spec)** | No trail for price changes, cancellations or refunds. | grep `Audit` |
| G6 | No **ReturnRecord** | **Confirmed (spec)** | Condition, damage notes, late days and late fee are lost, and deposit refund disputes can't be settled. | grep `return` fields in `Booking.ts` |
| G7 | No **invoice numbering** | **Confirmed (spec)** | Legal and accounting need sequential, unique, immutable numbers. | grep `invoice` in `src/` |

## 3. Additional gaps found

| # | Gap | Why it matters | Re-check |
|---|---|---|---|
| G8 | No **Order** (sale / parent) entity | An immediate sale has no record. A mixed cart (sale + rental) needs one parent for the invoice and payments. | grep `Order`/`Sale` |
| G9 | No **Counter** collection | Invoice numbers need an atomic `$inc`. `count()+1` races. | grep `Counter` |
| G10 | No **KioskDevice** entity | Kiosk access must be paired and revocable without a staff login. | n/a (new) |
| G11 | Invite / reset **tokens** | Single-use, hashed, expiring tokens need storage. | n/a (new) |
| G12 | **Unique item vs quantity** tracking unclear | A dress is usually one physical item with one barcode. Earrings may be qty 12 on one barcode. Availability must count quantity. | Read `availability.ts`: does it sum `qty`? |
| G13 | **Price snapshots** on booking lines | A price change after booking must not reprice existing bookings. | Check `Booking.ts` for `unitPrice` on line |
| G14 | **Buffer snapshot** on booking line | Changing the default buffer must not move existing windows. | Check whether `blockedUntil` is stored or computed |
| G15 | **Extension history** | Extensions change `endDate`. There's no record of the original. | Check `Booking.ts` |
| G16 | **Line-level windows** | Items in one booking may come back on different days (partial return). The window must live on each line, not only on the booking. | Check whether `blockedFrom/Until` sit on booking or line |
| G17 | **Product status** (`active`, `archived`, `out_of_service`, `lost`) | Damaged or lost items must stop being bookable without deleting their history. | grep `status` in `Product.ts` |
| G18 | **Store timezone** | "Whole days in UTC" needs a rule for turning the store's local "today" into a UTC day. | Read `lib/dates.ts` |
| G19 | **Idempotency key** on checkout | A network retry must not create a duplicate order or booking. | n/a (new) |

## 4. Proposed entity sketches

Field lists are proposals for Phase 2 and later. Money is always integer minor units and dates are UTC day-starts (`Date` at 00:00Z).

### User (G1, G11)
| Field | Type | Notes |
|---|---|---|
| `name`, `email` | string | email unique, lowercase |
| `role` | `'admin' \| 'staff'` | |
| `passwordHash` | string? | null until invite accepted |
| `status` | `'invited' \| 'active' \| 'deactivated'` | |
| `token` | `{ hash, purpose: 'invite'\|'reset', expiresAt }?` | single active token; cleared on use |
| `lastLoginAt` | Date? | |
Index: `{ email: 1 } unique`, `{ 'token.hash': 1 } sparse`.
**Decision:** tokens live on User (one active token per user), not in a separate collection. See DECISIONS D-03.

### KioskDevice (G10)
| `name`, `pairingCodeHash?`, `pairingExpiresAt?`, `deviceTokenHash?`, `pairedAt?`, `lastSeenAt?`, `revokedAt?`, `createdBy` |
|---|

### Wishlist (G2)
| Field | Type | Notes |
|---|---|---|
| `code` | string(6) | unambiguous alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, unique while live |
| `items` | `{ productId, mode: 'rent' \| 'sale', note?, addedAt }[]` | no prices stored (prices are read live); `note` ≤ 200 chars (D-167); `mode` chosen by the customer (D-185) |
| `customerName`, `phone` | string, string | required (D-184, changes OQ-12); index `phoneKey` for the POS match |
| `eventDate?` | Date | optional |
| `deviceId` | ObjectId | |
| `status` | `'open' \| 'claimed' \| 'dismissed' \| 'expired'` | queue = open, ordered by `createdAt` (server time) then a sequence (D-188) |
| `dismissedBy?`, `dismissedAt?` | | D-186 |
| `claimedBy?`, `claimedAt?`, `orderId?` | | |
| `expiresAt` | Date | TTL index removes it 30 days after expiry |

### Order (G8)
A mixed cart makes **two orders** in one transaction (D-191): a sale order and a rental order.
| Field | Type | Notes |
|---|---|---|
| `kind` | `'sale' \| 'rental'` | D-191 |
| `number` | string | sale: invoice number from Counter `invoice:<year>`; rental: its booking's number. Immutable |
| `customerId?` | ObjectId | required if the order has a rental line |
| `saleLines` | `{ productId, nameSnapshot, qty, unitPrice, discount, tax }[]` | |
| `bookingIds` | ObjectId[] | rentals in this order |
| `totals` | `{ subtotal, discount, tax, total, depositDue }` | snapshot |
| `status` | `'open' \| 'paid' \| 'partially_paid' \| 'void'` | |
| `idempotencyKey` | string | unique |
| `createdBy`, `wishlistId?`, `termsVersion` | | |
| `salesStaffId?` | ObjectId → User | "Closed by" for staff sales (D-207); active user at checkout; absent = not assigned. Index `{ salesStaffId: 1, createdAt: -1 }` for the Staff report |

### Booking line additions (G13–G16)
`{ productId, nameSnapshot, qty, unitPrice, depositAmount, bufferDays, startDate, endDate, blockedFrom, blockedUntil, returnedAt?, outcome?: 'ok'|'damaged'|'lost' }` plus `extensions: { fromEnd, toEnd, by, at, fee }[]` on the booking.

### Payment (G3)
| Field | Type | Notes |
|---|---|---|
| `orderId`, `bookingId?` | ObjectId | |
| `kind` | `'sale' \| 'rental' \| 'deposit' \| 'deposit_refund' \| 'refund' \| 'late_fee' \| 'damage_charge' \| 'extension_fee'` | |
| `direction` | `'in' \| 'out'` | amount is always positive |
| `amount` | int | minor units |
| `method` | string | must be in `StoreSettings.paymentMethods` |
| `reference?`, `note?` | string | |
| `takenBy`, `at` | | |
Payments are **append-only**. Corrections are new opposite entries.

### ReturnRecord (G6)
`{ bookingId, lineIndex, returnedAt, condition: 'good'|'needs_cleaning'|'damaged'|'lost', damageNotes?, photos?: string[], lateDays, lateFee, damageCharge, depositRefunded, processedBy }`

### StoreSettings (G4), a single document
`storeName, address, contact, timezone, currency (ISO 4217), currencyMinorDigits, tax: { mode: 'inclusive'|'exclusive'|'none', rates: { id, label, percentBp }[] , defaultRateId }, paymentMethods: string[], rental: { defaultBufferDays, depositRule: { type: 'flat'|'percent'|'per_product', value }, lateFee: { type: 'per_day_flat'|'per_day_percent', value, graceDays }, minAdvancePercent, requireFullPaymentAtPickup }, invoice: { prefix, nextResetsYearly }, terms: { version, text }, wishlistTtlHours, email: { fromName, fromAddress } }`
All values are configurable. Placeholder defaults are in open-questions.md.

### Counter (G9)
`{ _id: 'invoice:2026', seq: number }` updated with `findOneAndUpdate({$inc:{seq:1}}, {upsert:true})` inside the checkout transaction. Phase 8c adds `booking:<year>` (Booking.bookingNumber, BK-…) and `receipt:<year>` (Receipt.number, RCP-…), each bumped in the transaction that creates the record (D-193).

### Receipt (Phase 8c, D-192)
`{ number (RCP-…, unique), bookingId, orderId, paymentIds: ObjectId[], at, takenBy }`. One per action that takes money in on a booking (checkout, pickup, return, extension, a later payment). Refunds and "Deposit offset" entries get none. Payment gains `receiptId?`.

### AuditLog (G5)
`{ at, actorType: 'user'|'device'|'system', actorId, action, entity, entityId, before?, after?, reason? }`. Append-only, index `{ entity:1, entityId:1, at:-1 }`, `{ actorId:1, at:-1 }`.
Audited actions: price/deposit change, product archive, booking cancel/extend/backdate/date edit, override of a conflict, payment void, refund, deposit refund, invoice void, settings change, user invite/role/deactivate, device pair/revoke.

## 5. Risks if the gaps stay open

| Gap | Risk |
|---|---|
| G3, G6 | Deposits held can't be reported. Disputes can't be settled. |
| G7, G9 | Duplicate or skipped invoice numbers, which is an accounting and legal exposure. |
| G12 | Ornaments with qty > 1 are either over-blocked (qty treated as 1) or double-booked. |
| G13, G14 | Changing a price or buffer silently rewrites past bookings. |
| G16 | A partial return either frees too much stock or too little. |
| G18 | "Today" is off by one for stores far from UTC, so staff see the wrong pickups. |
| G19 | A double-tap on a flaky network creates two bookings for one dress. |

## 6. Re-check checklist (run when the Phase 1 code lands)
1. Confirm the status enum in `lib/constants.ts` matches [booking-state-machine.md](booking-state-machine.md).
2. Confirm `availability.ts` sums quantities and filters on blocking statuses only.
3. Confirm whether windows sit on the booking or on its lines (G16).
4. Confirm `dates.ts` normalises to UTC midnight and has an inclusive day-count helper.
5. Confirm the Product fields: tracking mode, status, buffer override, deposit override.
6. Update this file. Change each verdict to `Confirmed (code)` or `Refuted (code)`.

## 7. Phase 3 notes (2026-11-09)
`src/validators/product.ts` didn't exist, so Phase 3 wrote it from api-contract §4 (D-99). When `src/models/Product.ts` lands, check it has, or add:
- `sku` (string, upper-case, **unique index**) and `barcode` (**unique index**), both upper-case.
- `description?`, `costPrice?` (never in Staff or kiosk DTOs), `images: [{ url, alt }]` (order matters: the first is primary, D-102).
- `bufferDays?` (per-product override, G14), `depositAmount?`, `rentalPriceUnit`, `tracking`, `status` (G17), `version`.
- Availability windows read only `blockedFrom`, `blockedUntil`, `bufferDays` and `qty` per **line** (G16, D-113). `npm run check:availability` checks the timeline against the overlap rule over the mock seed.
G12 (quantity tracking) and G13/G14 (snapshots) are assumed by the inventory screens: a quantity item shows free units per day, and the edit form says price, deposit and buffer changes apply to new bookings only.

## 8. Phase 7 notes (2026-11-09)
Fields the mocks now need, so the real models must add them (all additive):

| Entity | Field | Why |
|---|---|---|
| Booking line | `priceUnit`, `rentalDays` (snapshot), `lineTotal`, `condition?` (after return) | Extension fees at the booked rate (D-154); conditions per D-146 |
| Booking | `notes?`, `extensions[].by`, `pickup? { at, by, idChecked, idNote?, photos[], note?, overrideReason? }`, `cancellation? { at, by, reason, note? }`, `completedAt?` | Detail page, history, audits (D-143 to D-149) |
| ReturnRecord (G6) | `condition: 'good' \| 'needs_repair' \| 'damaged' \| 'lost'` (not `needs_cleaning`), `returnDate` (store day) next to `returnedAt`, `photos[]`, `processedBy` | D-146, D-161 |
| Payment (G3) | `reference?`, `note?`; method `"Deposit offset"` for fees paid from the deposit (never in `paymentMethods`) | D-151 |
| Customer | `measuredOn?`, `measurementHistory[] { measuredOn, values, recordedBy, recordedAt }`, `idProofs[] { kind, fileName, contentType, size, storageKey (private), uploadedBy, uploadedAt }`, `createdAt` | D-152, D-153 |
| StoreSettings.rental | `earlyPickupDays?` (default 0, OQ-20) | D-143 |
| Product | units marked out of service or lost by a return reduce `usableQty`; audited (`product.out_of_service`, `product.lost`) | E5, E6 |
| AuditLog (G5) | new actions: `booking.pickup`, `booking.return`, `booking.extend`, `booking.cancel`, `booking.complete`, `booking.notes`, `payment`, `refund`, `deposit.refund`, `customer.update`, `customer.id_proof.add/view/remove` | api-contract §1 |

## 9. Phase 8 notes (2026-11-10)
Kiosk fields the mocks use (all additive):

| Entity | Field | Why |
|---|---|---|
| Product | `tags?: string[]` (≤ 12, ≤ 30 chars, case-insensitive unique), `featured?: boolean` (only meaningful with `showOnKiosk`) | Style filter (D-164), welcome slideshow (D-171) |
| Product images | `placeholder?` per image: a tiny data URI (e.g. 16 px WebP, base64) made at upload | Blurred placeholders on the kiosk (D-168) |
| StoreSettings | `kiosk: { showPrices, idleSeconds (30–600, default 60), exitPinHash }`; the DTO says `exitPinSet` and never returns the PIN | D-169, D-170 |
| Wishlist (G2) | `items[].note?`, `items[].mode`, `customerName`, `phone` (required), `deviceId`, `createdKey` (Idempotency-Key, unique per device), `dismissed` status | D-167, D-184 to D-188 |
| AuditLog (G5) | `wishlist.claim`, `wishlist.dismiss` | D-186 |
| AuditLog (G5) | `kiosk.exit` (device, ok or failed) | D-170 |

## 10. Phase 8c notes (2026-11-10)
| Entity | Field | Why |
|---|---|---|
| Order (G8) | `kind: 'sale' \| 'rental'`, `number` replaces `invoiceNumber` (a sale's invoice number or the booking's number) | Separate bills (D-191) |
| Booking | `bookingNumber` (BK-…, Counter `booking:<year>`) | Bookings aren't bills (D-193) |
| Receipt | new collection, see §4 | One bill per rental payment (D-192) |
| Payment (G3) | `receiptId?` | D-192 |
| StoreSettings (G4) | `invoice.bookingPrefix` (default BK), `invoice.receiptPrefix` (default RCP), all three distinct; `rental.requireFullPaymentAtPickup` default **false** | D-193, D-195 |

## 11. Phase 9 notes (2026-11-11)
| Entity | Field | Why |
|---|---|---|
| StoreSettings (G4) | `terms.refundPolicy?` (≤ 2,000, not versioned); `emailSender.reviewUrl?` (https) | D-201, D-202 |
| EmailLog | new: `{ kind, bookingId?, orderId?, userId?, to, sentAt, providerId?, status }`, unique on `kind + bookingId` for the scheduled kinds | Reminders go once (D-200, api-contract §3.10) |
| Order (G8) | **gap**: the DTO should carry `termsVersion` (the rental order has it); invoices print the current version's number and text today | Invoice must show the terms the customer accepted |
| Order (G8) | **gap**: snapshot the tax rate label and percentage (`totals.taxRate: { label, percentBp }`); the invoice says "Tax included" without the rate so a later rate change can't misprint | GST invoices usually name the rate |
| Booking lines | (no change) per-line discount and tax are derived from the rental order's snapshot totals (`rentalLineAmounts`, D-199); store them on the line if the backend prefers | Exact per-line figures on reprints |

## 12. Phase 9b notes (2026-11-11)
| Entity | Field | Why |
|---|---|---|
| Order (G8) | `salesStaffId?` (ObjectId → User), on both orders of a mixed cart; checked active in the checkout transaction | Staff sales: who closed the customer (D-207) |
| User | (no change) `GET /api/users/directory` projects `{ _id, name, role }` where `status: 'active'` | POS picker readable by Staff (D-208) |
