# Booking state machine (server)

**This file is canonical for backend work (D-229).** It adds the server's view to `docs/01-analysis/booking-state-machine.md`: permissions, guards, locks, idempotency and audit for every transition. The business rules don't change. The reference behaviour is `src/services/mock/bookings.ts` and `orders.ts`. The pure helpers are `bookingActionState()` (`src/lib/booking-actions.ts`), `checkCart`, `effectiveWindow` and `overlaps` (`src/services/mock/availability.ts`, moving to `src/lib/availability.ts` in B0), and `settleReturn` and `lateFeeFor` (`src/lib/rental-fees.ts`).

## 1. States and blocking
| Status | Blocks stock? | Window per line | Terminal |
|---|---|---|---|
| `reserved` | yes | `[startDate, endDate + bufferDays]` | |
| `picked_up` | yes | same; extended by T3. **Overdue:** keeps blocking until `today + bufferDays` (D-89) | |
| `returned` | yes, for the cleaning buffer | `[startDate, actualReturn + bufferDays]` (early return shrinks it, late return grows it) | |
| `completed` | no | — | ✓ |
| `cancelled` | no | — | ✓ |

**Overlap rule (the hard rule).** An existing window blocks a request when `existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom`, and the existing booking's status is in `BLOCKING_STATUSES`. For quantity items, the free count on a day is `usableQty − Σ qty` of the blocking lines that cover that day. **No role can override a conflict.**

`draft` is in `BOOKING_STATUSES` for the UI but is never stored, because there are no cart holds (D-20).

## 2. Diagram
```
           POST /api/orders (T1)
   (none) ───────────────────────► reserved ──T2 dates / T3 extend──┐
                                      │  │ ◄─────────────────────────┘
                     T5 cancel        │  │ T4 pickup
   cancelled ◄────────────────────────┘  ▼
                                      picked_up ──T3 extend──┐
                                         │  ◄────────────────┘
                     T6 return (all lines; T6a partial stays picked_up)
                                         ▼
                                      returned ──T7 complete / T7a cron──► completed
```

## 3. Transitions on the server
**As built (B5).** `src/server/booking-transitions.ts` holds the table (`TRANSITIONS`: from-statuses, to, route permission; a test checks it against the routes). Every action runs in one transaction that first takes the **order lock** (`$inc Order.ledgerRev`, D-300), re-reads the booking, checks the from-status (`409 INVALID_TRANSITION { from, action }`), and writes its payments, receipt and audit rows in the same transaction. A CU below is that check under the lock. Checkout is `src/server/checkout.ts` (D-299). Early pickup stores `pickedUpOn` (D-306). T7a runs lazily before booking reads (D-310).

**Guard key:**
- **TX+L** = a Mongo transaction that bumps `Product.availabilityRev` for each product in sorted id order, re-reads the blocking bookings inside the transaction, and re-runs the pure check. A failure aborts with 409.
- **CU** = a conditional update `findOneAndUpdate({ _id, status: <from> }, …)`. No match → `409 INVALID_TRANSITION { from, action }`.

Every money-taking transition also runs inside a transaction (payments, receipt, counters and audit together).

| # | From → To | Endpoint | Permission (+ caps) | ↑ | K | Guard | Business guards | Availability effect | Money and documents | Audit |
|---|---|---|---|---|---|---|---|---|---|---|
| T1 | — → `reserved` | `POST /api/orders` | `orders:create` (+ `bookings:backdate`, `orders:discount_any`) | | ✓ | TX+L | start ≥ today unless backdate cap + reason (E9); customer set; product active, rentable, `usableQty`; sale lines leave every future booking its units; advance ≥ `minAdvanceBp` | Each line blocks `[start, end + buffer]` (buffer snapshot) | Rental order + `BK-` number; sale order + invoice number (a mixed cart is both or neither, D-191); payments `rental`, `deposit`, `sale`; one `RCP-` receipt if money came in (D-192); confirmation email | `order.create`, `booking.create`, `payment`, `booking.backdate` |
| T2 | `reserved` → `reserved` | `PATCH /api/bookings/[id]/dates` *(no UI)* | `bookings:edit_dates` (+ `bookings:edit_dates_backward`) | | ✓ | TX+L, `excludeBookingId`, plus a CU on `reserved` | New window free; Staff forward only | Old window released and new one blocked, atomically | Re-priced at the snapshot rate (OQ-19); difference shown as balance | `booking.date_edit` (before/after) |
| T3 | `reserved`/`picked_up` → same | `POST /api/bookings/[id]/extend` (`dryRun` → quote) | `bookings:extend` | | ✓ (not dry-run) | TX+L, `excludeBookingId` | `newEnd > endDate`; `[endDate + 1, newEnd + buffer]` free; else `BOOKING_CONFLICT { latestEnd }` (E2) | `blockedUntil = newEnd + buffer` | `extension_fee` (snapshot rate, D-154); receipt if paid | `booking.extend` |
| T4 | `reserved` → `picked_up` | `POST /api/bookings/[id]/pickup` | `bookings:pickup` (+ `bookings:override_balance`) | | ✓ | CU on `reserved`. **Early pickup** (`today < start`) also takes TX+L and moves `blockedFrom` to today after a re-check | `today ≥ start − earlyPickupDays`, else `PICKUP_TOO_EARLY`; `checklist.idChecked`; balance paid when `requireFullPaymentAtPickup`, else `PICKUP_BALANCE_DUE` unless the override cap + reason; deposit collected | unchanged (or earlier `blockedFrom`) | `rental` balance, `deposit`; receipt; photo keys stored privately | `booking.pickup` |
| T5 | `reserved` → `cancelled` | `POST /api/bookings/[id]/cancel` | `bookings:cancel` (Admin since B5, D-302; + `bookings:cancel_after_start` when today > start; + `orders:refund` when it refunds) | ↑ with refunds | ✓ | CU on `reserved` | Reason required; refunds ≤ paid (`REFUND_EXCEEDS_PAID`), deposit refund ≤ held | **Released at once** | `refund`, `deposit_refund` (no receipt); cancellation email | `booking.cancel`, `refund` |
| T6 | `picked_up` → `returned` | `POST /api/bookings/[id]/return` (`dryRun` → quote) | `bookings:return` (+ `bookings:override_late_fee`, `bookings:backdate`) | | ✓ (not dry-run) | CU on `picked_up` (the last line flips the status) | Never rejected for lateness (D-10); deposit refund ≤ held | Per returned line: `blockedUntil = returnDate + buffer` | `settleReturn()`: unpaid rent, then late fee, then damage, paid from the deposit offset first, then payments (D-196); `deposit_refund`; receipt if money came in; damaged or lost lowers `usableQty` (E5, E6) | `booking.return`, `fee.waive`, `product.out_of_service`, `product.lost` |
| T6a | `picked_up` (partial) | same | same | | ✓ | CU on `picked_up`, `$set` per line | — | Returned lines as T6; others unchanged | as T6 for those lines | `booking.return` |
| T7 | `returned` → `completed` | `POST /api/bookings/[id]/complete` | `bookings:complete` | | | CU on `returned` | `note` required when `today < max(blockedUntil)` (cleaning ends early, D-149) | `blockedUntil = min(blockedUntil, today)` | — | `booking.complete` (+ `early`) |
| T7a | `returned` → `completed` | `GET /api/cron/daily` (and lazily on read) | `cron:run` | | | CU on `returned` | `today > max(lines.blockedUntil)` | none | — | system actor |

**Late return colliding with the next booking (E3).** The return is still saved. The response carries `nextBookingConflicts`, and the dashboard raises an alert. Nothing is rejected.

**Not allowed:**
- `picked_up → cancelled`
- anything out of `completed` or `cancelled`
- `returned → picked_up`

Each of these returns `409 INVALID_TRANSITION`. The UI hides these actions (`bookingActionState`), but the server never relies on that.

## 4. Order and wishlist states
| Order status | Meaning | Changes on |
|---|---|---|
| `open` | Rental with nothing paid | checkout |
| `partially_paid` | `0 < paid < total` | any payment (recomputed from Payments) |
| `paid` | `paid ≥ total` (a sale is always `paid` at checkout, OQ-36) | payment |
| `void` | Number kept, marked VOID; reserved bookings cancelled; refunds stay explicit (E26) | `POST /api/orders/[id]/void` (↑, K, TX) |

| Wishlist | Transition | Guard |
|---|---|---|
| `open` → `claimed` | `POST …/claim` | One `findOneAndUpdate({ code, status: 'open', expiresAt > now })`. A loser gets `409 WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }` |
| `open` → `dismissed` | `POST …/dismiss` | Same pattern; otherwise `INVALID_TRANSITION` |
| `open` → `expired` | time | Computed (`expiresAt < now`) → `410 WISHLIST_EXPIRED` |
| `claimed` + order | checkout with `wishlistCode` | `orderId` set inside the checkout transaction |

## 5. Invariants (server tests, B5)
1. For any product and day, Σ qty of the blocking lines covering that day ≤ `usableQty`. Property test with concurrent checkouts: two parallel `POST /api/orders` for the last unit → exactly one 201 and one `409 BOOKING_CONFLICT`.
2. Every status change has an `AuditLog` row, written in the same transaction.
3. Deposit refunded ≤ deposit collected, per booking.
4. `blockedUntil ≥ blockedFrom` on every line.
5. Nothing leaves `cancelled` or `completed`.
6. **New:** an idempotent replay creates no second order, payment, receipt or counter increment.
7. **New:** Σ Payment `in` − `out` per order equals `paid` in the DTO. Payments are never updated or deleted.

## 6. Edge cases and the phase that tests them
| # | Case | Server rule | Tested in |
|---|---|---|---|
| E1 | Two terminals, same dress | TX+L; the loser gets 409 with the failing lines only | B5 |
| E2 | Extension collides | `409 BOOKING_CONFLICT { latestEnd }` | B5 |
| E3 | Late return collides | Saved; `nextBookingConflicts` returned; dashboard alert | B5 |
| E4 | Early return | Window = return + buffer; no refund of unused days | B5 |
| E5 | Damaged | ReturnRecord; `usableQty − qty`; future bookings flagged | B5 |
| E6 | Lost | Same + deposit forfeited + optional charge | B5 |
| E7 | Price changed after booking | Line snapshots used | B5 |
| E8 | Qty > 1 | Σ qty per day | B5 |
| E9 | Backdated | Staff `403 BACKDATE_NOT_ALLOWED`; Admin with a reason, audited | B5 |
| E10 | Unknown barcode | `404 UNKNOWN_BARCODE { code }` | B3 |
| E11 | Offline or power loss | Same Idempotency-Key on retry → same response | B5 |
| E12 | Wishlist item unavailable | `available: false` + `reason` on load | B6 |
| E14 | Wishlist loaded twice | `409 WISHLIST_CLAIMED` | B6 |
| E15 | Deposit refund > held | `400 DEPOSIT_REFUND_EXCEEDS_HELD { held }` | B5 |
| E16 | Action on a terminal booking | `409 INVALID_TRANSITION` | B5 |
| E17 | Partial return | T6a | B5 |
| E18 | UTC day boundary | `toStoreDay(now, timezone)` on the server; test at 23:30 and 00:30 store time | B0 ✅, B5 |
| E19 | Archive with future bookings | `409 PRODUCTS_HAVE_BOOKINGS` unless `confirmFutureBookings` | B3 |
| E21 | Double-tap "Complete sale" | Idempotency record `in_progress` → `409 REQUEST_IN_PROGRESS`, then a replay | B5 |
| E23 | Kiosk left mid-wishlist | Nothing stored until submit | B6 |
| E24 | Kiosk stolen | Revoke → `401 DEVICE_REVOKED` on the next call | B6 |
| E25 | Settings change mid-cart | The order snapshots at commit | B5 |
| E26 | Invoice voided | Number kept; reserved bookings cancelled | B5 (no UI) |
| E27 | 1-day rental | Window `[start, start + buffer]` | B5 |
