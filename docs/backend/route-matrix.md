# Route permission matrix (generated)

Generated from every `src/app/api/**/route.ts` by `src/server/b8-matrix.server-test.ts`, which also calls each route as each caller and checks the answer. Do not edit by hand: `UPDATE_ROUTE_MATRIX=1 npm run test:server`, then review the diff. ✓ = past the guard (the handler decides), 401 = not signed in / not a paired kiosk / not the cron secret, 403 = `FORBIDDEN` for that permission. Staff and Admin need `PASSWORD_CHANGE_REQUIRED` cleared first on every route but `session:self` ones; "always" step-up routes answer `401 STEP_UP_REQUIRED` without a password re-entry in the last 5 minutes, "sometimes" ones only for some bodies (permissions.md §3). `webhook` routes are Meta’s WhatsApp webhook: only a request signed with the app secret (X-Hub-Signature-256) gets past the guard, so every caller here is 401. The dev-only `/api/dev/storage` route (the local Cloudinary stand-in, 404 in production) is excluded.

117 handlers.

| Method | Route | Auth | Permission | Step-up | Signed out | Staff | Admin | Kiosk | Cron |
|---|---|---|---|---|---|---|---|---|---|
| POST | `/api/access-requests` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/audit` | session | `audit:read` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/auth/login` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/auth/password/change` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/auth/session` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/auth/signout` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/auth/step-up` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/availability/check` | session | `availability:check` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/bookings` | session | `bookings:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/bookings/[id]` | session | `bookings:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| PATCH | `/api/bookings/[id]` | session | `bookings:notes` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/bookings/[id]/cancel` | session | `bookings:cancel` | sometimes | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/bookings/[id]/complete` | session | `bookings:complete` |  | 401 | ✓ | ✓ | 401 | 401 |
| PATCH | `/api/bookings/[id]/dates` | session | `bookings:edit_dates` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/bookings/[id]/extend` | session | `bookings:extend` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/bookings/[id]/messages` | session | `notifications:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/bookings/[id]/pickup` | session | `bookings:pickup` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/bookings/[id]/return` | session | `bookings:return` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/bookings/counts` | session | `bookings:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/categories` | session | `categories:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/categories` | session | `categories:write` |  | 401 | 403 | ✓ | 401 | 401 |
| DELETE | `/api/categories/[id]` | session | `categories:write` |  | 401 | 403 | ✓ | 401 | 401 |
| PATCH | `/api/categories/[id]` | session | `categories:write` |  | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/cron/daily` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| POST | `/api/cron/daily` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| GET | `/api/cron/notifications` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| POST | `/api/cron/notifications` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| GET | `/api/cron/reminders` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| POST | `/api/cron/reminders` | cron | `cron:run` |  | 401 | 401 | 401 | 401 | ✓ |
| GET | `/api/customers` | session | `customers:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/customers` | session | `customers:write` |  | 401 | ✓ | ✓ | 401 | 401 |
| DELETE | `/api/customers/[id]` | session | `customers:delete` | always | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/customers/[id]` | session | `customers:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| PATCH | `/api/customers/[id]` | session | `customers:write` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/customers/[id]/bookings` | session | `bookings:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/customers/[id]/contact` | session | `customers:read_pii` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/customers/[id]/duplicates` | session | `customers:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/customers/[id]/id-proofs` | session | `customers:id_proof_upload` |  | 401 | ✓ | ✓ | 401 | 401 |
| DELETE | `/api/customers/[id]/id-proofs/[proofId]` | session | `customers:id_proof_delete` | always | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/customers/[id]/id-proofs/[proofId]` | session | `customers:id_proof_view` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/customers/[id]/id-proofs/presign` | session | `customers:id_proof_upload` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/customers/[id]/merge` | session | `customers:merge` | always | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/customers/[id]/whatsapp` | session | `customers:write` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/customers/search` | session | `customers:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/dashboard` | session | `dashboard:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/devices` | session | `devices:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/devices` | session | `devices:manage` | always | 401 | 403 | ✓ | 401 | 401 |
| DELETE | `/api/devices/[id]` | session | `devices:manage` | always | 401 | 403 | ✓ | 401 | 401 |
| PATCH | `/api/devices/[id]` | session | `devices:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/devices/[id]/code` | session | `devices:manage` | always | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/devices/pair` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/documents/[token]` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/emails/test` | session | `emails:test` |  | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/health` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/invites/[token]` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/invites/[token]/accept` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/kiosk/catalogue` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| POST | `/api/kiosk/exit` | session_or_device | `kiosk:exit` |  | 401 | 403 | ✓ | ✓ | 401 |
| GET | `/api/kiosk/facets` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| GET | `/api/kiosk/featured` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| GET | `/api/kiosk/products/[id]` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| GET | `/api/kiosk/products/[id]/availability` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| GET | `/api/kiosk/settings` | session_or_device | `kiosk:read` |  | 401 | 403 | ✓ | ✓ | 401 |
| POST | `/api/kiosk/wishlists` | device | `kiosk:wishlist_create` |  | 401 | 401 | 401 | ✓ | 401 |
| GET | `/api/me` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/me/sessions` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| DELETE | `/api/me/sessions/[sid]` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/me/sessions/revoke-others` | session | `session:self` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/notifications` | session | `notifications:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/notifications/[id]/resend` | session | `notifications:resend` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/notifications/stats` | session | `notifications:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/notifications/templates` | session | `settings:read` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/notifications/test` | session | `notifications:test` | always | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/orders` | session | `orders:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/orders` | session | `orders:create` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/orders/[id]` | session | `orders:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/orders/[id]/email` | session | `orders:email` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/orders/[id]/invoice` | session | `orders:invoice_pdf` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/orders/[id]/payments` | session | `orders:payment` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/orders/[id]/refunds` | session | `orders:refund` | always | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/orders/[id]/void` | session | `orders:void` | always | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/orders/quote` | session | `orders:create` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/password-reset` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/products` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/products` | session | `products:write` |  | 401 | 403 | ✓ | 401 | 401 |
| DELETE | `/api/products/[id]` | session | `products:delete` | always | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/products/[id]` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| PATCH | `/api/products/[id]` | session | `products:set_out_of_service` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/products/[id]/availability` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/products/bulk` | session | `products:write` |  | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/products/by-barcode/[code]` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/products/facets` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/products/labels` | session | `products:read` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/reports/[name]` | session | `reports:read` |  | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/settings` | session | `settings:read` |  | 401 | 403 | ✓ | 401 | 401 |
| PATCH | `/api/settings` | session | `settings:write` | always | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/settings/pos` | session | `settings:read_pos` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/settings/public` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/setup` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| GET | `/api/setup/status` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/uploads/[uploadId]/complete` | session | `uploads:create` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/uploads/presign` | session | `uploads:create` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/users` | session | `users:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/users` | session | `users:manage` | sometimes | 401 | 403 | ✓ | 401 | 401 |
| DELETE | `/api/users/[id]` | session | `users:manage` | always | 401 | 403 | ✓ | 401 | 401 |
| PATCH | `/api/users/[id]` | session | `users:manage` | sometimes | 401 | 403 | ✓ | 401 | 401 |
| DELETE | `/api/users/[id]/invite` | session | `users:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/users/[id]/invite` | session | `users:manage` | sometimes | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/users/[id]/sign-out` | session | `users:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| POST | `/api/users/[id]/unlock` | session | `users:manage` |  | 401 | 403 | ✓ | 401 | 401 |
| GET | `/api/users/directory` | session | `users:read_directory` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/webhooks/whatsapp` | public | `public` |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST | `/api/webhooks/whatsapp` | webhook | `webhooks:whatsapp` |  | 401 | 401 | 401 | 401 | 401 |
| GET | `/api/wishlists` | session | `wishlists:handle` |  | 401 | ✓ | ✓ | 401 | 401 |
| GET | `/api/wishlists/[code]` | session | `wishlists:handle` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/wishlists/[code]/claim` | session | `wishlists:handle` |  | 401 | ✓ | ✓ | 401 | 401 |
| POST | `/api/wishlists/[code]/dismiss` | session | `wishlists:handle` |  | 401 | ✓ | ✓ | 401 | 401 |
