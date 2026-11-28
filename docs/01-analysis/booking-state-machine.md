# Booking Status State Machine

> **Superseded for backend work by [docs/backend/booking-state-machine.md](../backend/booking-state-machine.md) (D-229, 2026-11-17).** The business rules here still hold; the server doc adds permissions, locks and audit.

> Status names `reserved`, `picked_up` and `returned` come from the Project Context. `completed` and `cancelled` are proposed non-blocking statuses. **Re-check against `lib/constants.ts`** when the code lands.

## 1. Definitions

| Term | Rule |
|---|---|
| Rental days | `endDate − startDate + 1` (inclusive). A 5-day rental runs from day 1 to day 5. |
| Buffer | `bufferDays`, snapshotted on the line at booking time. Default comes from `StoreSettings.rental.defaultBufferDays`, with an optional per-product override. **2** matches the brief's example (5-day rental → 7 days blocked). |
| Window | `blockedFrom = startDate`, `blockedUntil = endDate + bufferDays` (both inclusive UTC days). |
| Overlap | `existing.blockedFrom <= req.blockedUntil AND existing.blockedUntil >= req.blockedFrom` |
| Blocking statuses | `reserved`, `picked_up`, `returned` |
| Available qty | `product.stockQty − Σ line.qty` over overlapping lines on blocking bookings. Excludes units that are out of service or lost. |

Windows live **on each booking line** (schema-gaps G16). Booking status is the aggregate: a booking is `returned` once every line is returned.

## 2. Diagram

```mermaid
stateDiagram-v2
    [*] --> reserved: checkout (POST /api/orders)
    reserved --> reserved: edit dates / extend (re-check availability)
    reserved --> picked_up: pickup
    reserved --> cancelled: cancel / no-show
    picked_up --> picked_up: extend (re-check availability)
    picked_up --> returned: return (all lines)
    returned --> completed: mark ready (manual) or window ends (auto)
    cancelled --> [*]
    completed --> [*]
```

## 3. Transition table

| # | From → To | Trigger / endpoint | Who | Guards | Effect on availability | Side effects |
|---|---|---|---|---|---|---|
| T1 | — → `reserved` | `POST /api/orders` | Staff, Admin | Availability check passes in the transaction. `startDate ≥ today`, unless Admin with reason. Customer is set. | Blocks `[start, end+buffer]` per line | Rental order + booking number (BK-…); a sale in the same cart is its own order with the invoice number (D-191). Deposit-due figure; payments recorded if taken, with a receipt (D-192). Confirmation email (if enabled). |
| T2 | `reserved` → `reserved` | `PATCH /api/bookings/[id]` (dates) | Staff (forward only), Admin | New window free, excluding this booking itself | Old window released, new one blocked, atomically | AuditLog with before and after. Price recalculated (OQ-19). |
| T3 | `reserved`/`picked_up` → same | `POST /api/bookings/[id]/extend` | Staff, Admin | `newEnd > endDate`. Window `[endDate+1, newEnd+buffer]` is free. | `blockedUntil = newEnd + buffer` | `extensions[]` entry, extension fee line, AuditLog |
| T4 | `reserved` → `picked_up` | `POST /api/bookings/[id]/pickup` | Staff, Admin | `today ≥ startDate − earlyPickupDays` (default 0; OQ-20). Balance paid if `requireFullPaymentAtPickup` (default off, D-195: the balance can wait for the return; Admin may override when on). Deposit collected. | Unchanged. An early pickup moves `blockedFrom` to today after a re-check. | Payments, pickup checklist, AuditLog |
| T5 | `reserved` → `cancelled` | `POST /api/bookings/[id]/cancel` | Staff (before start), Admin | Reason required | **Released at once** | Refund payments per policy (OQ-17), AuditLog, cancellation email |
| T6 | `picked_up` → `returned` | `POST /api/bookings/[id]/return` | Staff, Admin | Every line has a ReturnRecord | Per line: `blockedUntil = actualReturn + buffer`. **Early** shrinks the window; **late** extends it. | ReturnRecord, late fee, damage charge, deposit refund payments. A late return that collides with the next booking raises a **conflict alert** (see §7 E3). Lost item → product unit marked `lost`. |
| T6a | `picked_up` (partial) | same endpoint, subset of lines | Staff, Admin | — | Returned lines: as T6. Others: unchanged. | Booking stays `picked_up` until all lines are returned |
| T7 | `returned` → `completed` | `POST /api/bookings/[id]/complete` | Staff, Admin | — | `blockedUntil = min(blockedUntil, today)` (ready early) | AuditLog, because it shortens the buffer |
| T7a | `returned` → `completed` | automatic, lazy on read or daily job | system | `today > max(line.blockedUntil)` | none (window already over) | — |

**Not allowed:**
- `picked_up → cancelled`. The item is physically out, so it must come back first.
- Anything out of `cancelled` or `completed`. Re-renting means a new booking.
- `returned → picked_up`.

## 4. Availability rules by status

| Status | Blocks stock? | Window used |
|---|---|---|
| `reserved` | Yes | `[startDate, endDate + buffer]` |
| `picked_up` | Yes | same (moves when extended) |
| `returned` | Yes, for the cleaning buffer | `[startDate, actualReturn + buffer]` |
| `completed` | No | — |
| `cancelled` | No | — |

## 5. Money touchpoints by transition

| Transition | Possible payment kinds |
|---|---|
| T1 | `rental` (full, advance ≥ `minAdvanceBp`, or none, D-194), `deposit`; a `sale` in the same cart belongs to the separate sale order (D-191) |
| T3 | `extension_fee` |
| T4 | `rental` (balance), `deposit` |
| T5 | `refund` (of rental advance), `deposit_refund` |
| T6 | `rental` (unpaid balance, D-196), `late_fee`, `damage_charge`, `deposit_refund` (deposit held − unpaid rent − late fee − damage, if netting is allowed; OQ-21). The offset and money collected pay rent, then late fees, then damage. |

Every transition that takes money in on a booking (T1, T3, T4, T6, a later payment) issues one numbered rental receipt (RCP-…, D-192). Refunds and deposit offsets don't.

## 6. Invariants (test these in Phase 10)
1. For any product and day, Σ qty on blocking lines covering that day ≤ usable stock.
2. Every status change has an AuditLog row.
3. Deposit refunded ≤ deposit collected, per booking.
4. `blockedUntil ≥ blockedFrom` on every line.
5. No transition out of `cancelled` or `completed`.

## 7. Edge cases (rules to implement and test)

| # | Case | Rule |
|---|---|---|
| E1 | Two terminals book the same dress at once | Checkout runs in a Mongo transaction that bumps `product.version` and re-runs the overlap check. The loser gets `409 BOOKING_CONFLICT`, keeps its cart, and only the failing line is flagged. No cart holds: the add-to-cart check is advisory only. |
| E2 | Extension collides with the next booking | `409 BOOKING_CONFLICT`. P-10 offers the latest possible end date. |
| E3 | Late return collides with the next booking | Never reject the return. Save it, return `nextBookingConflicts`, show a banner on P-07 and an alert on AD-01. Staff resolve it (swap item, mark ready early, move dates). |
| E4 | Early return | Window shrinks to return + buffer. No refund of unused days (OQ-22). |
| E5 | Item damaged | ReturnRecord with notes, photos and charge. Unit → `out_of_service`. Future bookings on it are flagged on AD-01. |
| E6 | Item lost | Line outcome `lost`, usable qty −1, deposit forfeited + optional charge (OQ-23). Future bookings flagged. |
| E7 | Price changed after booking | Lines keep their snapshotted price, deposit and buffer. Only new quotes use the new values. |
| E8 | Qty > 1 | Available = usable qty − Σ overlapping blocking qty. A sale permanently reduces `stockQty`. |
| E9 | Backdated booking | Staff: `403 BACKDATE_NOT_ALLOWED`. Admin: allowed with a reason, audited, same availability check. |
| E10 | Unknown barcode | Non-blocking dialog on P-01: search by name, or (Admin) create a product with that barcode pre-filled. Focus returns to the scan field. |
| E11 | Network or power loss at the POS | Offline banner. Checkout and all money and status actions disabled. Cart persisted (Zustand + localStorage). Retry with the same Idempotency-Key. After a power loss, check P-05 for the last order. |
| E12 | Wishlist item now unavailable | Shown greyed out on P-02, can't be added |
| E14 | Wishlist loaded twice | `409 WISHLIST_CLAIMED` (who and when) |
| E15 | Deposit refund > held | `400 DEPOSIT_REFUND_EXCEEDS_HELD`. The UI caps the input. |
| E16 | Action on a cancelled or completed booking | `409 INVALID_TRANSITION`. Actions hidden. |
| E17 | Partial return | Returned lines release their own windows. The booking stays `picked_up`. |
| E18 | UTC day boundary | "Today" = the store-timezone date, normalised to UTC midnight (`toStoreDay()` in `lib/dates.ts`) |
| E19 | Archive a product with future bookings | Blocked unless Admin confirms. Existing bookings stay valid. |
| E21 | Double-tap "Complete sale" | Button locks on submit + Idempotency-Key |
| E23 | Kiosk left mid-wishlist | Idle timeout clears device state → K-02. Nothing is stored until submit. |
| E24 | Kiosk stolen | Admin revokes it on AD-07 → `401 DEVICE_REVOKED` |
| E25 | Settings change mid-cart | P-03 re-fetches the quote. The order snapshots values at commit. |
| E26 | Invoice voided | Number kept and marked VOID. Its reserved bookings are cancelled. Refunds are explicit. |
| E27 | 1-day rental (start = end) | Allowed. Window `[start, start + buffer]`. |
