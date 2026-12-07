# Permissions

**This file is canonical for backend work (D-229, D-234).**

Sources:
- `docs/01-analysis/api-contract.md` §1 (roles, Admin-only actions, Staff limits)
- `docs/01-analysis/screen-inventory.md` §0
- `src/lib/auth/redirect.ts`
- `src/proxy.ts`
- `docs/01-analysis/open-questions.md` (OQ-15, OQ-16, OQ-18)

How permissions are enforced:
- **API handlers.** Every handler declares one permission in `apiRoute({ permission })` ([api-contract.md §1.1](api-contract.md#11-apiroute-options-b0-srcserverapi-routets)).
- **Pages.** Every protected page calls `requirePageAuth(permission)`.
- **The checker.** The matrix below lives in code as `src/lib/auth/permissions.ts` (client-safe since B1; server code imports it through `src/server/permissions.ts`), a `Record<Role, Set<Permission>>` with deny-by-default `can()`. It is the only place roles turn into permissions. **The check always reads the role from the database**: the guard re-reads the user on every request (B1, D-265). The role inside the token only routes pages in the proxy.

## 1. Permissions
The format is `resource:action`. Capability permissions (marked **cap**) aren't route permissions on their own. A handler checks one when the input asks for something extra, for example a staff discount above the cap, a backdated date or a balance override.

| Permission | Meaning |
|---|---|
| `public` | No auth. Explicit, so a missing permission is a lint error rather than "open". |
| `session:self` | Any signed-in user acting on their own account: sign out, MFA, own sessions, step-up. |
| `admin:access` | Opening the admin-only part of `/admin` (pages only). |
| `users:read_directory` | Active users, `{ id, name, role }` only. |
| `users:manage` | List, invite, change role or status, resend or revoke invites, reset MFA. |
| `settings:read_pos` | The POS subset of settings. |
| `settings:read` / `settings:write` | The full StoreSettings document. |
| `categories:read` / `categories:write` | Categories. |
| `products:read` | Products, facets, by-barcode, product availability. |
| `products:read_cost` **cap** | `costPrice` included in product DTOs. |
| `products:write` | Create, edit, bulk, archive, change price or deposit. |
| `products:set_out_of_service` | A PATCH carrying only `status: 'out_of_service'` + `reason` + `version` (+ `confirmFutureBookings`, D-289). |
| `products:delete` **new B3** | `DELETE /api/products/[id]`: archive, or hard delete when nothing names the product (D-286). |
| `uploads:create` **new B3** | The upload routes' own permission; the handler then requires the kind's permission below (D-281). |
| `uploads:product_image` / `uploads:booking_photo` | Presign and complete for that upload kind. |
| `customers:read` / `customers:write` | Customers: list, profile, duplicates, create, update. Contact details come back masked (B4). |
| `customers:read_pii` **(B4)** | The full phone, email and address (`GET …/contact`), and with `customers:id_proof_view` an ID-proof link. Every use is audited (D-293). |
| `customers:id_proof_upload` / `customers:id_proof_view` / `customers:id_proof_delete` | ID proofs. |
| `customers:merge` / `customers:delete` | Merge, or anonymise. |
| `availability:check` | Advisory cart check. |
| `orders:create` | Checkout and quote. |
| `orders:discount_any` **cap** | A discount above `staffMaxDiscountPercent`. |
| `orders:read` | Order list and detail. |
| `orders:payment` | Take a payment on an order or booking. |
| `orders:refund` | Refund a sale or rental, or refund a deposit outside a return or cancel. |
| `orders:void` | Void an invoice (E26). |
| `orders:email` / `orders:invoice_pdf` | Email a document, download the PDF. |
| `bookings:read` / `bookings:notes` | Booking list, counts and detail; notes. |
| `bookings:pickup` / `bookings:return` / `bookings:extend` / `bookings:cancel` / `bookings:complete` / `bookings:edit_dates` | Transitions ([booking-state-machine.md](booking-state-machine.md)). |
| `bookings:backdate` **cap** | A start or return date before the store's today (E9). |
| `bookings:override_balance` **cap** | Pickup with a balance due when full payment is required. |
| `bookings:override_late_fee` **cap** | Change or waive the computed late fee. |
| `bookings:cancel_after_start` **cap** | Cancel a `reserved` booking on or after its start day. |
| `bookings:edit_dates_backward` **cap** | A date edit that moves a date earlier. |
| `dashboard:read` / `dashboard:read_money` **cap** | Dashboard counts; money KPIs (OQ-18). |
| `reports:read` | Every report and CSV export. |
| `emails:test` | Send a test email. |
| `audit:read` | The audit log. |
| `devices:manage` | Kiosk devices: create, pair code, rename, revoke. |
| `wishlists:handle` | POS queue, load, claim, dismiss. |
| `kiosk:read` | Kiosk catalogue, settings, featured, facets, product, date check. |
| `kiosk:wishlist_create` | Send a wishlist from the kiosk. |
| `kiosk:exit` | Check the staff exit PIN. |
| `cron:run` | Scheduled jobs (`CRON_SECRET`). |
| `notifications:read` **WhatsApp** | Customer WhatsApp messages: the log, the monthly counts, a booking's timeline and replies, the POS bill status. |
| `notifications:resend` **WhatsApp** | Resend a message (a new one, amounts as of now). |
| `notifications:test` **WhatsApp** | Send the sample message to your own number (Settings › WhatsApp, step-up). |
| `webhooks:whatsapp` **WhatsApp** | Meta's webhook, held only by the `webhook` principal (a valid `X-Hub-Signature-256`). |

## 2. Role matrix
The roles are `admin`, `staff`, `device` (a paired kiosk, D-04), `public` (anyone), `cron` and `webhook` (Meta's signed WhatsApp webhook, docs/whatsapp). Customers have no accounts (D-05). An Admin holds everything Staff holds.

| Permission | admin | staff | device | public | cron |
|---|:-:|:-:|:-:|:-:|:-:|
| `public` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `session:self` | ✓ | ✓ | | | |
| `admin:access` | ✓ | | | | |
| `users:read_directory` | ✓ | ✓ | | | |
| `users:manage` | ✓ | | | | |
| `settings:read_pos` | ✓ | ✓ | | | |
| `settings:read`, `settings:write` | ✓ | | | | |
| `categories:read` | ✓ | ✓ | | | |
| `categories:write` | ✓ | | | | |
| `products:read` | ✓ | ✓ | | | |
| `products:read_cost`, `products:write` | ✓ | | | | |
| `products:set_out_of_service` | ✓ | ✓ | | | |
| `products:delete` | ✓ | | | | |
| `uploads:create` | ✓ | ✓ | | | |
| `uploads:product_image` | ✓ | | | | |
| `uploads:booking_photo` | ✓ | ✓ | | | |
| `customers:read`, `customers:write`, `customers:read_pii`, `customers:id_proof_upload`, `customers:id_proof_view` | ✓ | ✓ | | | |
| `customers:id_proof_delete`, `customers:merge`, `customers:delete` | ✓ | | | | |
| `availability:check`, `orders:create`, `orders:read`, `orders:payment`, `orders:email`, `orders:invoice_pdf` | ✓ | ✓ | | | |
| `orders:discount_any`, `orders:refund`, `orders:void` | ✓ | | | | |
| `bookings:read`, `bookings:notes`, `bookings:pickup`, `bookings:return`, `bookings:extend`, `bookings:complete`, `bookings:edit_dates` | ✓ | ✓ | | | |
| `bookings:cancel` (B5, D-302) | ✓ | | | | |
| `bookings:backdate`, `bookings:override_balance`, `bookings:override_late_fee`, `bookings:cancel_after_start`, `bookings:edit_dates_backward` | ✓ | | | | |
| `dashboard:read` | ✓ | ✓ | | | |
| `dashboard:read_money`, `reports:read`, `emails:test`, `audit:read`, `devices:manage` | ✓ | | | | |
| `wishlists:handle` | ✓ | ✓ | | | |
| `kiosk:read`, `kiosk:exit` | ✓ (preview) | | ✓ | | |
| `kiosk:wishlist_create` | | | ✓ | | |
| `cron:run` | | | | | ✓ |
| `notifications:read` | ✓ | ✓ | | | |
| `notifications:resend` | ✓ | ✓ | | | |
| `notifications:test` | ✓ | | | | |
| `webhooks:whatsapp` | only the `webhook` principal (Meta's signature) | | | | |

### Rules the handler checks beyond the permission
| Rule | Where | Source |
|---|---|---|
| A Staff discount over `staffMaxDiscountPercent` (default 0) needs `orders:discount_any`, else `403 FORBIDDEN` | `POST /api/orders` | OQ-15 |
| Cancelling is Admin-only (B5, D-302; was Staff before the start day); a cancel that refunds money also needs `orders:refund` and a step-up | `POST /api/bookings/[id]/cancel` | T5, B5 prompt |
| Staff date edits move forward only (`bookings:edit_dates_backward`) | `PATCH /api/bookings/[id]/dates` | T2 |
| Staff may only set `status: 'out_of_service'` on a product, with a reason | `PATCH /api/products/[id]` | api-contract §1 |
| A backdated start or return date needs `bookings:backdate` and a reason, else `403 BACKDATE_NOT_ALLOWED` | orders, return | E9, D-16 |
| Field filtering: `costPrice` only with `products:read_cost`; dashboard money only with `dashboard:read_money`; the kiosk never sees stock counts, cost or customer data; the directory never shows emails | DTO mappers in `src/server/dto/*` | D-208, OQ-18, D-166 |
| An Admin may not change their own role or status (`SELF_CHANGE_NOT_ALLOWED`) or leave zero active admins (`LAST_ADMIN`) | `PATCH /api/users/[id]` | D-81 |
| An Admin may not delete themselves (`SELF_CHANGE_NOT_ALLOWED`) or the last active admin (`LAST_ADMIN`, checked inside the transaction) | `DELETE /api/users/[id]` | D-321 |
| Anything an actor may not see returns `404 NOT_FOUND` rather than 403, so its existence never leaks. Exception: whole areas such as `/api/reports`, which return 403. | all detail routes | — |
| **Nobody** can override an availability conflict | checkout, extend, date edit | Hard rule |

## 3. Screens
`requirePageAuth` runs in each route group's `layout.tsx` (area permission) and in each `page.tsx` (page permission). The proxy's behaviour is copied from `src/proxy.ts` and is only a UX guard.

| Route | ID | Page permission | Proxy (UX) | Notes |
|---|---|---|---|---|
| `/login`, `/signup`, `/forgot-password` | A-01, A-06, A-04 | `public` | Signed-in users go to their role home (`/login`, `/signup`) | |
| `/setup` | A-02 | `public` (404 once set up) | — | |
| `/accept-invite/[token]`, `/reset-password/[token]` | A-03, A-05 | `public` (token checked by the API) | Signed-in users bounced off `/accept-invite` | |
| `/unauthorized` | S-01 | `public` | — | |
| `/offline`, `/maintenance`, not-found, error | E-OFF, E-MNT, S-02, E-500 | `public` | `MAINTENANCE_MODE=1` rewrites everything to `/maintenance` (503) | |
| `/dev/design-system` | — | 404 in production unless `NEXT_PUBLIC_ENABLE_DESIGN_SYSTEM` | not matched | |
| `/account/security` (B2, gaps G-02/G-04) | — | `session:self` | `/login` if signed out | MFA, recovery codes, password, devices; admin shell for Admin, POS shell for Staff |
| `/admin` | AD-01 | `admin:access` + `dashboard:read` | Admin only, else `/unauthorized` | |
| `/admin/inventory`, `/admin/inventory/[id]`, `/admin/inventory/labels` | AD-02, AD-04, AD-05 | `admin:access` + `products:read` | Admin only | |
| `/admin/inventory/new`, `/admin/inventory/[id]/edit` | AD-03, AD-04e | `products:write` | Admin only | |
| `/admin/staff` | AD-06 | `users:manage` | Admin only | |
| `/admin/devices` **(gap G-05)** | AD-07 | `devices:manage` | Admin only | |
| `/admin/settings`, `/admin/settings/emails/[template]` | AD-08, AD-13 | `settings:read` | Admin only | |
| `/admin/reports` | AD-09 | `reports:read` | Admin only | |
| `/admin/audit` **(gap G-07)** | AD-10 | `audit:read` | Admin only | |
| `/admin/bookings`, `/admin/bookings/[id]` | AD-11, AD-11d | `bookings:read` | Admin or Staff (D-140) | Actions hidden per permission |
| `/admin/bookings/[id]/invoice` | AD-11i | `bookings:read` + `orders:read` | Admin or Staff | |
| `/admin/customers`, `/admin/customers/[id]` | AD-12, AD-12d | `customers:read` | Admin or Staff (D-140) | |
| `/pos` | P-01, P-02, P-03 | `orders:create` | Admin or Staff, else `/login` | |
| `/pos/orders` | P-05 | `orders:read` | Admin or Staff | |
| `/pos/bookings`, `/pos/bookings/[id]`, `/pos/bookings/[id]/invoice`, `/pos/calendar` | P-06…P-12 | `bookings:read` (+ `orders:read` for invoice) | Admin or Staff | |
| `/pos/customers`, `/pos/customers/[id]` | P-13, P-14 | `customers:read` | Admin or Staff | |
| `/kiosk/pair` | K-01 | `public` | — | |
| `/kiosk`, `/kiosk/catalogue`, `/kiosk/wishlist/[code]` | K-02…K-06 | `kiosk:read` via `requireDeviceOrAdmin()` | `tbv_device` cookie present, or an Admin session, else `/kiosk/pair` | The proxy only checks that the cookie exists; the handlers validate it |

In the **admin layout**, `requirePageAuth` lets Staff through only on `/admin/bookings*` and `/admin/customers*` (D-140). This mirrors `STAFF_ADMIN_PATHS` in `src/lib/auth/redirect.ts`.

## 4. Step-up and the first-sign-in password change
**No MFA (D-343, supersedes D-231).** Sign-in is password only. A user whose `passwordChangedAt` is empty (a password someone else set, e.g. the seed) reaches only `public` and `session:self` routes until they change it: everything else returns `403 PASSWORD_CHANGE_REQUIRED`, and pages redirect to `/account/security?first=1`. After the change they are never asked again. **B8 (D-361):** the same applies when a sign-in finds the password in a known breach (`passwordBreachedAt`, `passwordChangeReason: 'breached'`), until a new password is set.

**Step-up (D-232)**
- An action marked ↑ needs `stepUpAt` within the **last 5 minutes** (B2, D-273; was 10). Otherwise it returns `401 STEP_UP_REQUIRED { methods }`.
- `POST /api/auth/step-up` takes the password and stamps `stepUpAt` on this device's AuthSession.
- The client retries the original request **with the same Idempotency-Key**.

| Action marked ↑ | Endpoint |
|---|---|
| Refund, deposit refund outside a return | `POST /api/orders/[id]/refunds` |
| Void an invoice | `POST /api/orders/[id]/void` |
| Change a user's role or status; delete a user | `PATCH /api/users/[id]` (role/status), `DELETE /api/users/[id]` |
| Invite an Admin; issue a password-reset link for someone (B8, D-357) | `POST /api/users` (role admin), `POST /api/users/[id]/invite` (purpose reset) |
| Settings: every save (B2 prompt, D-273) | `PATCH /api/settings` |
| Delete an ID proof; merge or delete a customer | `DELETE …/id-proofs/[proofId]`, `POST …/merge`, `DELETE /api/customers/[id]` |
| Create, pair or revoke a kiosk device | `POST /api/devices`, `DELETE /api/devices/[id]` |

Not stepped up, on purpose:
- **Viewing an ID proof.** Staff check ID at the counter, so step-up there would stall pickups. Instead, every view is audited, rate-limited (30/h per user) and its link lasts 5 minutes.
- **Checkout and booking transitions.** The POS has to stay keyboard-fast. These are protected by idempotency and the audit log.

## 5. Audited actions
One `AuditLog` row per action, written in the same transaction as the change. Values are redacted per [data-model.md §4](data-model.md#4-encryption-hashing-and-redaction).

| Area | Actions |
|---|---|
| Auth | `setup` (success/failure), `user.login` (success/failure/denied, B1), `user.login.locked` (10th consecutive failure, D-264), `access.denied` (any 403 on a permission, B1), `user.invite`, `user.invite.accept`, `user.invite.revoke`, `user.password.reset`, `user.role`, `user.status`, `user.mfa.enable`, `user.mfa.disable`, `user.mfa.reset`, `session.revoke` (`signout`, `idle`, `self`, `others`, `admin`); B2 adds `user.update` (name), `user.password.change`, `user.password.reset_request`, `user.password.reset_link`, `user.unlock`, `user.step_up` (success/failure), `user.mfa.recovery_codes`, `user.mfa.recovery_used`; `user.delete` (`before` role/status, `meta.erased`, D-321) |
| Catalogue | `product.create`, `product.price`, `product.deposit`, `product.archive`, `product.activate`, `product.out_of_service`, `product.lost`, `product.stock`, `category.create/update/delete`; B3 adds `product.buffer`, `product.update` (other fields, by name; bulk category moves with before/after) and `product.delete` (D-290) |
| Settings | `settings.update` (sections changed, before/after; PIN redacted) |
| Customers | `customer.create`, `customer.update` (B4: `meta.fields` names only, never values), `customer.contact.view` (B4, critical: no row, no values), `customer.id_proof.add`, `customer.id_proof.view` (critical), `customer.id_proof.remove`, `customer.merge`, `customer.delete` |
| Orders and money | `order.create`, `order.void`, `order.email`, `payment`, `refund`, `deposit.refund`, `fee.waive` (late-fee override) |
| Bookings | `booking.create`, `booking.backdate`, `booking.date_edit`, `booking.pickup`, `booking.return`, `booking.extend`, `booking.cancel`, `booking.complete` (+ `early: true` when cleaning ends early), `booking.notes` |
| Kiosk | `device.create`, `device.code`, `device.rename`, `device.pair` (ok or failed), `device.revoke`, `kiosk.exit` (ok or failed), `wishlist.lookup` (ok or failed; never the code, D-332), `wishlist.claim`, `wishlist.dismiss` |
| Reports | `report.export` |
| Documents and email (B7) | `document.open` (an emailed link opened; no token stored), `email.test` (recipient hashed) |

## 6. Endpoint → permission
This is the same data as [api-contract.md §3](api-contract.md#3-endpoints-by-phase), arranged by permission. ↑ = step-up. The code's own declarations, with the expected answer for each caller, are generated into [route-matrix.md](route-matrix.md) and checked by `src/server/b8-matrix.server-test.ts` (B8).

| Permission | Endpoints |
|---|---|
| `public` | GET `/api/health` · GET `/api/setup/status` · POST `/api/setup` · POST `/api/auth/login` · GET `/api/auth/session` · GET `/api/invites/[token]` · POST `/api/invites/[token]/accept` · POST `/api/password-reset` · GET `/api/settings/public` · POST `/api/devices/pair` |
| `session:self` | POST `/api/auth/signout` · GET `/api/auth/mfa` · POST `/api/auth/password/change` · POST `/api/auth/mfa/enroll` · POST `/api/auth/mfa/enroll/verify` · POST `/api/auth/mfa/recovery-codes` ↑ · DELETE `/api/auth/mfa` ↑ · GET `/api/me/sessions` · DELETE `/api/me/sessions/[sid]` · POST `/api/me/sessions/revoke-others` · POST `/api/auth/step-up` |
| `users:read_directory` | GET `/api/users/directory` |
| `users:manage` | GET `/api/users` · POST `/api/users` (↑ admin) · PATCH `/api/users/[id]` (↑ role/status) · DELETE `/api/users/[id]` ↑ · POST `/api/users/[id]/invite` (↑ reset) · DELETE `/api/users/[id]/invite` · POST `/api/users/[id]/mfa/reset` ↑ · POST `/api/users/[id]/unlock` · POST `/api/users/[id]/sign-out` |
| `settings:read_pos` | GET `/api/settings/pos` |
| `settings:read` | GET `/api/settings` |
| `settings:write` | PATCH `/api/settings` ↑ |
| `categories:read` | GET `/api/categories` |
| `categories:write` | POST `/api/categories` · PATCH `/api/categories/[id]` · DELETE `/api/categories/[id]` |
| `products:read` | GET `/api/products` · GET `/api/products/[id]` · GET `/api/products/by-barcode/[code]` · GET `/api/products/facets` · GET `/api/products/labels` · GET `/api/products/[id]/availability` |
| `products:write` | POST `/api/products` · PATCH `/api/products/[id]` · POST `/api/products/bulk` |
| `products:set_out_of_service` | PATCH `/api/products/[id]` (the route's permission; anything beyond that change also needs `products:write`) |
| `products:delete` | DELETE `/api/products/[id]` (↑) |
| `uploads:create` → then `uploads:product_image`, `uploads:booking_photo` or `customers:id_proof_upload` | POST `/api/uploads/presign` · POST `/api/uploads/[uploadId]/complete` (the second permission follows the upload kind; a refusal is audited `access.denied`). They replaced the multipart `/api/uploads/product-images` in B3; `bookings.uploadPhoto` moves in B5 (D-238, G-13) |
| `customers:read` | GET `/api/customers` · GET `/api/customers/[id]` · GET `/api/customers/[id]/duplicates` |
| `customers:write` | POST `/api/customers` · PATCH `/api/customers/[id]` |
| `customers:read_pii` | GET `/api/customers/[id]/contact` (RL user 120/h); also demanded by GET `…/id-proofs/[proofId]` |
| `customers:id_proof_upload` | POST `/api/customers/[id]/id-proofs/presign` · POST `/api/customers/[id]/id-proofs` |
| `customers:id_proof_view` | GET `/api/customers/[id]/id-proofs/[proofId]` (+ `customers:read_pii` in the handler) |
| `customers:id_proof_delete` | DELETE `/api/customers/[id]/id-proofs/[proofId]` ↑ |
| `customers:merge` | POST `/api/customers/[id]/merge` ↑ |
| `customers:delete` | DELETE `/api/customers/[id]` ↑ |
| `availability:check` | POST `/api/availability/check` |
| `orders:create` | POST `/api/orders/quote` · POST `/api/orders` |
| `orders:read` | GET `/api/orders` · GET `/api/orders/[id]` |
| `orders:payment` | POST `/api/orders/[id]/payments` |
| `orders:refund` | POST `/api/orders/[id]/refunds` ↑ |
| `orders:void` | POST `/api/orders/[id]/void` ↑ |
| `orders:email` | POST `/api/orders/[id]/email` |
| `orders:invoice_pdf` | GET `/api/orders/[id]/invoice` |
| `bookings:read` | GET `/api/bookings` · GET `/api/bookings/counts` · GET `/api/bookings/[id]` |
| `bookings:notes` | PATCH `/api/bookings/[id]` |
| `bookings:edit_dates` | PATCH `/api/bookings/[id]/dates` |
| `bookings:pickup` | POST `/api/bookings/[id]/pickup` |
| `bookings:return` | POST `/api/bookings/[id]/return` |
| `bookings:extend` | POST `/api/bookings/[id]/extend` |
| `bookings:cancel` | POST `/api/bookings/[id]/cancel` (↑ when it refunds) |
| `bookings:complete` | POST `/api/bookings/[id]/complete` |
| `dashboard:read` | GET `/api/dashboard` |
| `reports:read` | GET `/api/reports/[name]` for revenue, items, balances, overdue, staff (JSON, or `format=csv`) |
| `emails:test` | POST `/api/emails/test` |
| `audit:read` | GET `/api/audit` |
| `public` (B7) | GET `/api/documents/[token]`: an emailed document link; signed, 7 days, one stored PDF, RL ip 60/15 min |
| `devices:manage` | GET `/api/devices` · POST `/api/devices` ↑ · PATCH `/api/devices/[id]` · DELETE `/api/devices/[id]` ↑ |
| `wishlists:handle` | GET `/api/wishlists` · GET `/api/wishlists/[code]` · POST `/api/wishlists/[code]/claim` · POST `/api/wishlists/[code]/dismiss` |
| `kiosk:read` | GET `/api/kiosk/settings` · GET `/api/kiosk/catalogue` · GET `/api/kiosk/facets` · GET `/api/kiosk/featured` · GET `/api/kiosk/products/[id]` · GET `/api/kiosk/products/[id]/availability` |
| `kiosk:wishlist_create` | POST `/api/kiosk/wishlists` |
| `kiosk:exit` | POST `/api/kiosk/exit` |
| `cron:run` | GET, POST `/api/cron/daily`, `/api/cron/notifications`, `/api/cron/reminders` |
| `notifications:read` | GET `/api/notifications`, `/api/notifications/stats`, `/api/bookings/[id]/messages` |
| `notifications:resend` | POST `/api/notifications/[id]/resend` (idempotent) |
| `notifications:test` | POST `/api/notifications/test` (step-up) |
| `settings:read` | GET `/api/notifications/templates` |
| `customers:write` | POST `/api/customers/[id]/whatsapp` |
| `webhooks:whatsapp` | POST `/api/webhooks/whatsapp` (GET is `public`: Meta's verify-token handshake) |
