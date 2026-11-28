# Gaps between frontend and backend

**This file is canonical for backend work (D-229).** Phase numbers follow the owner's list (D-250). Each gap has an ID, a proposed fix, and the phase that closes it.
- **UI work** means a frontend change, made in that phase alongside the handlers.
- **Service** means only `src/services/*` or `src/lib/auth/live.ts` changes; the screens stay the same.

## 1. Backend with no UI
| ID | Backend feature | What's missing in the UI | Proposed fix | Phase | Kind |
|---|---|---|---|---|---|
| G-01 | MFA challenge at login (`MFA_REQUIRED`, `MFA_INVALID`) | Login has no second step | `LoginForm` step 2: a 6-digit code field ("Use a recovery code" link) that resubmits email + password + `mfaCode`; keep the password in memory only for this step; on lockout, show the same `RATE_LIMITED` countdown | B2 ✅ | UI |
| G-02 | MFA enrolment, recovery codes, `MFA_ENROLLMENT_REQUIRED` | No account page | New `/account/security` (both shells' user menu → "Security"): QR from `otpauthUrl` (generated client-side, never sent elsewhere), verify code, show recovery codes once (copy/download), regenerate, turn off (Staff). Admin without MFA is redirected here (`requirePageAuth`); `http.ts` sends `MFA_ENROLLMENT_REQUIRED` to it | B2 ✅ | UI |
| G-03 | Step-up (`STEP_UP_REQUIRED`, `POST /api/auth/step-up`) | No modal | A `StepUpDialog` in the shells that listens for a `tbv:step-up` event fired by `http.ts` on that code; password (+ code when enrolled); on success, the original call is retried with the **same** Idempotency-Key. `ConfirmDialog` callers stay unchanged | B2 ✅ | UI + service |
| G-04 | Session/device list (`/api/me/sessions*`) | No list | A section on `/account/security`: device, last active, "This device", Sign out, "Sign out everywhere else" | B2 ✅ | UI |
| G-05 | Kiosk devices (`/api/devices*`) | AD-07 not built; no `devices` service | `src/services/devices.ts` + mock; `/admin/devices` (DataTable, PairingCodeDialog with large digits and a 10-min countdown, rename, revoke with step-up); sidebar item | B6 ✅ | UI + service |
| G-06 | Kiosk pairing (`POST /api/devices/pair`) and `DEVICE_REVOKED` | `/kiosk/pair` is a placeholder; `DEVICE_REVOKED` not handled; the mock sets `tbv_device` from JS | Pairing keypad on `/kiosk/pair` (8 digits, `PAIRING_CODE_INVALID`, `RATE_LIMITED`); `http.ts` fires `tbv:device-revoked` on that code → the kiosk shell sends the device to `/kiosk/pair`; `DemoPairButton` stays mock-only | B6 ✅ (`/kiosk/pair` moved to `(kiosk-pair)`, D-333) | UI |
| G-07 | Audit log (`GET /api/audit`, **live since B7**: cursor `{ items, nextCursor }`, D-338) | AD-10 not built | `/admin/audit`: DataTable with entity/actor/action/date filters and a before/after diff (redacted server-side) | B7 | UI |
| G-08 | `StoreSettings.security.requireStaffMfa`, `rental.earlyPickupDays`, `rental.minAdvanceBp` (exists since 8c), `staffMaxDiscountPercent` | No Settings fields for three of these | Add them to Settings › Rental rules and a new Security tab. **B2:** Security tab with `requireStaffMfa` done; the rental fields remain | B2 ◐ | UI |
| G-09 | Void invoice, date edit (T2), customer merge and delete, `POST /api/orders/quote` | Not built (merge is a stub). **B4:** merge and erasure endpoints + `customers.merge()` / `customers.remove()` exist; screens still to do, plus a Settings field for `privacy.financialRetentionYears` | Void: Admin action on the order drawer and AD-11d (↑). T2: "Change dates" dialog reusing `RentalDatesModal`. Merge: review screen from DuplicatesCard. Delete: Admin action on P-14 (↑). Quote: optional, since the POS prices with the shared `pricing.ts`; the server re-prices at checkout anyway | B5/B4 | UI |
| G-10 | Barcode generation | Not built (contract item dropped) | Keep barcodes as entered or scanned; if needed later, `POST /api/products/[id]/barcode` from a counter | later | — |
| G-11 | Sale orders admin page | Sale invoices print only from the POS confirmation | Reuse P-05 under `/admin/orders` (Admin) | B7 | UI |
| G-12 | `Content-Disposition` CSV filename; 401 on CSV | ✅ B7: `http.text()` fires `tbv:unauthenticated` and returns the header's filename; `reports.csv` uses it | — | B7 | service |
| G-13 | Upload flow (presign → storage (Cloudinary, D-378) → complete) | ~~The three uploaders POST multipart to the app~~ **Products done in B3** (D-281, D-284): `products.uploadImage` = presign → XHR form POST to the bucket (progress kept) → complete, via `src/services/uploads.ts` | **`bookings.uploadPhoto` done in B5** (D-304): presign → form POST → complete → `{ key, url }`; `PhotoPicker` saves keys, shows links. **`customers.uploadIdProof` done in B4** (customer presign → form POST → finalise) | B3 ✅ / B4 ✅ / B5 ✅ | service |
| G-14 | `/api/health` | ~~`OfflineBanner` uses `navigator.onLine` only~~ **Done in B0** (D-249) | `useOnline` also polls `GET /api/health` every 30 s when visible and any service is live | B0 ✅ | service |

## 2. UI with no planned backend
| ID | UI feature | Today | Proposal | Default (decision) |
|---|---|---|---|---|
| G-20 | Held carts (POS "Held carts") | `held[]` in the `tbv-pos-cart` localStorage on one terminal; no audit; lost if the browser data is cleared | Optional `HeldCart` collection (`{ lines, customerId, heldBy, heldAt, expiresAt }`, TTL 7 d) with `GET/POST/DELETE /api/held-carts`; no stock effect (D-20) | **Stay client-only in v1** (D-242). Revisit if staff hand carts between terminals |
| G-21 | Active cart and its Idempotency-Key | localStorage (E11 crash safety) | — | Stays client-side. The server keeps only the replay record |
| G-22 | Kiosk wishlist before submit | sessionStorage | — | Client-only by design (E23) |
| G-23 | Terminal preferences (scan sound, thermal paper, grid view, sidebar) | localStorage | — | Client-only |
| G-24 | Dev wishlist routes `/api/dev/wishlists*` | In-memory store shared by tablet and POS in mock mode | Replaced by B6 handlers | ✅ Deleted at go-live (D-369) |

## 3. Frontend follow-ups found while mapping (not gaps in the backend)
- **Cache invalidation.**
  - `'calendar'` is a dead prefix; the calendar's key is `bookings-range:`.
  - Checkout only invalidates `pos:`, so admin `bookings`, `dashboard`, `orders:` and `products:` refresh only on focus.
  - Payment and refund don't invalidate `booking-counts`, `recent-bookings` or `report:`.
  - These matter once data is shared across terminals. Fix in B5.
- **`SessionExpiredModal` isn't mounted in the kiosk shell.** This is correct: kiosk auth is a device, not a session.
