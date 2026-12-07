# Backend API contract

> **D-343 (2026-11-19):** TOTP / two-step sign-in is removed. Every `/api/auth/mfa*` endpoint, `POST /api/users/[id]/mfa/reset`, `mfaCode` on login and step-up, `MFA_REQUIRED`, `MFA_INVALID`, `MFA_ENROLLMENT_REQUIRED` and `security.requireStaffMfa` below are historical. Sign-in is one step; a first sign-in on a password nobody has changed must change it (`PASSWORD_CHANGE_REQUIRED`).

**This is the canonical contract for backend work (D-229).** It was reconciled from these sources:
- `docs/01-analysis/api-contract.md`
- `docs/handoff/backend-integration.md` §2–§6
- the live calls in `src/services/*.ts`
- `src/lib/auth/types.ts`
- the decisions D-228 onwards

Related documents:
- Permissions: [permissions.md](permissions.md)
- Models: [data-model.md](data-model.md)
- Booking states: [booking-state-machine.md](booking-state-machine.md)
- Every frontend caller: [frontend-inventory.md](frontend-inventory.md)
- Gaps: [gaps.md](gaps.md)
- Defaults: [open-questions.md](open-questions.md)

When this file and an older doc disagree, this file wins for server work. §5 lists every difference and the decision taken.

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Runtime | Next.js route handlers on the **Node** runtime (`export const runtime = 'nodejs'`), deployed on Vercel (D-236). One cached Mongoose connection per instance. |
| Base | `/api/*`. JSON in and out, except PDF, CSV and the Cloudinary upload (§1.4). |
| Wrapper | **Every** handler is `export const POST = apiRoute({ … }, handler)`. A handler without `apiRoute` fails a lint rule and a test (B0). See §1.1. |
| Pages | Every protected page (server component) calls `await requirePageAuth('<permission>')` before rendering (§1.2). The proxy is only a UX guard. |
| Auth kinds | `session`: an Auth.js v5 JWT cookie holding `sub`, `role`, `sid`, `sv`, `mfa` and `stepUpAt`, checked against the database in the `jwt` callback (D-233). `device`: an httpOnly `tbv_device` cookie, hashed and looked up on every call. `public`: no auth. `cron`: `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron). |
| Money | Integer minor units (int ≥ 0). The currency comes from `StoreSettings` and never from a request. The server recomputes every price, total, discount, tax and fee with `src/lib/{pricing,rental-fees,invoice,money}.ts`. Client totals are ignored. |
| Dates | Days travel as `YYYY-MM-DD` and are stored as UTC midnight `Date`. Instants are ISO 8601 UTC. "Today" is `toStoreDay(now, settings.timezone)`, resolved on the server, never from the server clock's zone. |
| IDs | 24-hex ObjectId strings. Document numbers (`TBV-…`, `BK-…`, `RCP-…`) are display values. |
| Lists | `?page=1&pageSize=25` (max 100) → `{ items, page, pageSize, total }`. Sorted newest first unless the endpoint says otherwise (products sort by name). |
| Optimistic lock | Products and settings carry `version`. A PATCH must send it, and a mismatch returns `409 STALE_VERSION { current }`. Checkout locks use a separate counter, `Product.availabilityRev` (handoff §5), never `version`. |
| Idempotency | Every money-moving POST (marked **K** in §3) requires an `Idempotency-Key` header (UUID v4). The handler stores `(key, route, actorId)` → `{ status, body, requestHash }` for **24 h** (TTL). A replay with the same body returns the stored response byte for byte. The same key with a different body returns `409 IDEMPOTENCY_KEY_REUSED`. A missing key returns `400 VALIDATION_FAILED` with an issue on `headers.idempotency-key`. A replay that arrives while the first request is still running returns `409 REQUEST_IN_PROGRESS`, which the client retries with the same key. |
| Validation | Bodies and queries are parsed with the **same Zod schemas** the screens use (`src/validators/*`). Handlers copy validated fields into queries or updates one by one. A raw body is never spread into `$set` or a filter. Unknown keys are stripped (`z.object` default). Strings are length-capped by their schemas. |
| Body limits | JSON ≤ 100 KB (checked against `content-length`, then while streaming) → `413 PAYLOAD_TOO_LARGE`. Vercel caps every request body at 4.5 MB, so files never pass through a handler (§1.4). |
| CSRF | Auth.js cookies are `SameSite=Lax`, `Secure`, `HttpOnly` (`__Host-tbv.session`). On top of that, `apiRoute` rejects any non-GET whose `Sec-Fetch-Site` (when sent) isn't `same-origin` or whose `Origin` is missing or isn't `APP_URL` → `403 FORBIDDEN { reason: 'origin' }`. No Referer fallback (B1, D-263). Bodies must be `application/json` (else 415). Cron is exempt by auth kind; uploads go to Cloudinary, not the app. |
| Request ID | `apiRoute` sets `x-request-id` (taken from Vercel's `x-vercel-id`, else a UUID) and logs one structured line per request: route, status, ms, actorType, actorId. It never logs bodies, tokens, codes, passwords, phone numbers or emails (D-241). |
| Errors | `{ "error": { "code", "message", "details"? } }`. `message` is a plain sentence the screen shows as is (§2). An unexpected error returns `500 INTERNAL { requestId }` and never includes a stack trace. |
| Rate limits | A Mongo-backed fixed window, `RateLimit` collection with TTL (D-243), keyed per route + per subject (email, IP, device or user). Returns `429 RATE_LIMITED { retryAfterSec }` plus a `Retry-After` header. Limits are listed per endpoint in §3. |
| Audit | Every action listed in [permissions.md §5](permissions.md#5-audited-actions) writes one `AuditLog` row in the same transaction as the change. The row holds actor, action, entity, before/after (redacted) and reason. |
| Responses | `Cache-Control: no-store` on everything except `/api/settings/public`, `/api/health` and the kiosk catalogue reads (`private, max-age=30`). |

### 1.1 `apiRoute()` options (B0, `src/server/api-route.ts`)
```ts
apiRoute({
  permission: Permission | Permission[],    // required, checked against the role's matrix (permissions.md §2); 'public' is explicit
  auth: 'session' | 'device' | 'session_or_device' | 'public' | 'cron',
  body?: ZodSchema, query?: ZodSchema, params?: ZodSchema,
  idempotent?: true,                         // requires and stores Idempotency-Key
  stepUp?: true | ((input) => boolean),      // permissions.md §4
  rateLimit?: { key: 'ip' | 'user' | 'device' | 'email', limit: number, windowSec: number },
  maxBodyBytes?: number,                     // default 100 KB
}, async ({ actor, body, query, params, req }) => Response | DTO)
```
The steps run in this order:
1. Request ID.
2. Origin check.
3. Body size.
4. Auth (session or device lookup).
5. First-sign-in password gate (`403 PASSWORD_CHANGE_REQUIRED`, D-343; replaced the Admin MFA gate).
6. Permission.
7. Rate limit.
8. Zod parse.
9. Step-up.
10. Idempotency lookup.
11. Handler.
12. Store the idempotent response.
13. Error mapping.

`actor` is `{ type: 'user', id, role, sid, mfa, stepUpAt? } | { type: 'device', id } | { type: 'cron' } | { type: 'anonymous' }` (`src/server/actor.ts`; `sid` is the AuthSession `_id`, the role comes from the database). A handler returns data (200; `null` → 204), `json(body, status)`, `noContent()` or a `Response` (not on idempotent routes). It gets `ctx.idempotencyKey`, `ctx.ip`, `ctx.userAgent` and `ctx.audit(entry, { session?, critical? })` (B1: a transaction session or `critical` makes a failed audit write fail the request; otherwise best effort). A 403 on the permission is audited as `access.denied`. Built in B0, hardened in B1: `src/server/api-route.ts`; full rules in [security.md](security.md).

### 1.2 `requirePageAuth(permission | permission[])` (B1, `src/server/page-auth.ts`)
Server-only, called first in every protected `page.tsx` and in the `(admin)`/`(pos)` layouts (`session:self`). Wired in B1; the session is re-checked against the database on every page load (security.md §10).
- No session → `redirect('/login?next=…&reason=session-expired')` (`next` comes from the proxy's `x-tbv-path` header).
- A first sign-in that hasn't changed its password → `redirect('/account/security?first=1')` (D-343; replaced the MFA redirect of D-231/D-257).
- Missing permission → `redirect('/unauthorized?from=…')`.

Kiosk layouts use `requireDeviceOrAdmin()`, which redirects to `/kiosk/pair`. The screen → permission table is in [permissions.md §3](permissions.md#3-screens).

### 1.3 Server-only boundary
- Everything under `src/server/**` and `src/models/**` starts with `import 'server-only'`.
- Client components import only `src/validators`, `src/lib` (the pure, zod-free modules) and `src/services`.
- B0 adds an ESLint `no-restricted-imports` rule for `@/models` and `@/server` in `src/components` and `src/app/**/*.tsx` files that hold `'use client'`.

### 1.4 File uploads: signed POST straight to Cloudinary (D-238, D-378)
1. `POST /api/uploads/presign` with `{ kind, contentType, size, customerId? }`. The server checks the permission for `kind`, the size (≤ 5 MB) and the type, then creates a pending `Upload` (TTL 1 h). It returns `{ uploadId, url, fields, expiresAt }`: a signed Cloudinary upload form for public ID `tmp/<uploadId>` (`raw`, delivery type `authenticated`, `overwrite=false`). The signature pins the public ID and type but can't pin size or content type, so step 3 checks both from the bytes. `expiresAt` is 5 minutes away; Cloudinary itself accepts a signature for 1 hour, the life of the `Upload` row.
2. The browser POSTs the form straight to Cloudinary. XHR keeps upload progress (`products.uploadImage`).
3. The server completes the upload:
   - **Product image or booking photo:** `POST /api/uploads/[uploadId]/complete`.
   - **ID proof:** `POST /api/customers/[id]/id-proofs` with `{ uploadId, kind }`.

   The server then:
   - reads the object's first bytes and checks the magic number, not the extension;
   - re-encodes images with `sharp` (this strips EXIF, including GPS);
   - writes the final object (product images to the public bucket as WebP plus a placeholder; booking photos and ID proofs as private `authenticated` assets);
   - deletes `tmp/`;
   - marks the `Upload` as used, so it is single-use and can only be completed by the user who created it.

   Failures return `400 UPLOAD_INVALID` with a sentence the screen shows ("Use a JPG, PNG or WebP photo up to 5 MB.").

The CSP's `connect-src` allows `https://api.cloudinary.com`. The daily cron deletes `tmp/` uploads older than a day (D-378).

---

## 2. Error codes

The UI branches on `code`, never on the HTTP status (`src/services/http.ts`). `ApiErrorCode` (`src/services/errors.ts`) and `AuthErrorCode` (`src/lib/auth/types.ts`) must list every code below. Codes marked **new** are added in the phase shown.

| Code | HTTP | When | `details` | UI handling today |
|---|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Zod parse failed, or a business rule on input | `{ issues: ZodIssue[] }` (kiosk wishlist: `{ unavailableProductIds }`) | Forms map `issues[].path` onto fields |
| `UPLOAD_INVALID` **new B3** | 400 | Magic bytes, size or type wrong; upload unknown, used or not owned | `{ reason }` | Upload fields show `message` |
| `PRODUCT_NOT_SELLABLE` / `PRODUCT_NOT_RENTABLE` | 400 | Line mode not offered | `{ lineIndex }` | Cart line flag |
| `PAYMENT_METHOD_INVALID` | 400 | Method not in settings (or "Deposit offset" sent by a client) | — | Payment panel |
| `PAYMENT_EXCEEDS_BALANCE` | 400 | Overpayment | `{ balanceDue }` | Payment panel |
| `REFUND_EXCEEDS_PAID` | 400 | Refund > net paid | `{ refundable }` | Refund/cancel dialog |
| `DEPOSIT_REFUND_EXCEEDS_HELD` | 400 | Refund > deposit held | `{ held }` | Return/cancel dialog |
| `PAIRING_CODE_INVALID` **B6** | 400 | Wrong or expired pairing code | — | K-01 (gap: not built) |
| `INVALID_CREDENTIALS` | 401 | Unknown email, wrong password or deactivated user (one message for all three) | — | Login generic error |
| `UNAUTHENTICATED` | 401 | No session; session expired, revoked (`sv` or `sid`) or deactivated | — | Fires `tbv:unauthenticated` → session re-check → session-expired modal (D-225) |
| `STEP_UP_REQUIRED` **new B2** | 401 | Sensitive action and `stepUpAt` older than 10 min | `{ methods: ['password'] \| ['password','totp'] }` | **Gap:** step-up modal. Doesn't fire the session event (the code isn't `UNAUTHENTICATED`). |
| `DEVICE_REVOKED` | 401 | Kiosk cookie missing, unknown or revoked | — | **Gap:** kiosk should go to `/kiosk/pair` |
| `FORBIDDEN` | 403 | Permission missing, or `Origin` failed | `{ required: Permission[] }` or `{ reason: 'origin' }` | `RequireRole` 403 panel or `message` |
| `PASSWORD_CHANGE_REQUIRED` (D-343) | 403 | A first sign-in (`passwordChangedAt` empty) calls anything except `public`/`session:self` routes | — | Redirect to `/account/security?first=1` |
| `BACKDATE_NOT_ALLOWED` | 403 | Staff start date or return date before today | — | Dialog `message` |
| `INVALID_PIN` | 403 | Wrong kiosk exit PIN | `{ attemptsLeft }` | Kiosk exit keypad |
| `SETUP_TOKEN_INVALID` | 403 | Wrong `SETUP_TOKEN` | — | Setup field error |
| `NOT_FOUND` | 404 | Generic; also used for anything the actor may not see (never reveals that it exists) | — | Not-found states |
| `UNKNOWN_BARCODE` | 404 | Barcode miss | `{ code }` | POS unknown-barcode dialog |
| `SETUP_NOT_AVAILABLE` | 404 | An admin already exists | — | "Already set up" card |
| `WISHLIST_NOT_FOUND` | 404 | Bad code | — | Wishlist loader |
| `BOOKING_CONFLICT` | 409 | Availability failed (checkout, extend, date edit) | `{ lines: AvailabilityLineResult[] }`; extend adds `{ latestEnd, currentEnd, requestedEnd }` (D-121) | Conflict dialog, flagged lines |
| `STOCK_INSUFFICIENT` | 409 | Sale qty > free stock | `{ lines }` | Cart line flag |
| `PRODUCT_UNAVAILABLE` | 409 | Archived, out of service or lost | `{ productId, status }` | Cart line flag |
| `STOCK_BELOW_BOOKED` | 409 | Stock lowered below units booked on a future day | `{ maxBooked, day }` | Product form |
| `PRODUCTS_HAVE_BOOKINGS` | 409 | Deactivating without `confirmFutureBookings` | `{ products: [{ id, name, bookingCount }] }` | Confirm dialog |
| `PRODUCT_IN_USE` **new B3** | 409 | Hard delete of a product an order, booking or wishlist names | `{ bookingCount, orderCount, wishlistCount }` | — (no UI; archive instead) |
| `INVALID_TRANSITION` | 409 | Status disallows the action (booking, wishlist, user invite) | `{ from, action }` | Dialog `message`; actions hidden |
| `PICKUP_BALANCE_DUE` | 409 | Balance unpaid and `requireFullPaymentAtPickup` | `{ balanceDue, depositDue }` | Pickup dialog |
| `PICKUP_TOO_EARLY` | 409 | Before `start − earlyPickupDays` | `{ earliest }` | Pickup dialog |
| `DUPLICATE_SKU` / `DUPLICATE_BARCODE` | 409 | Unique index hit | `{ productId, field }` | Product form field |
| `DUPLICATE_EMAIL` | 409 | User email in use | — | Invite modal field |
| `DUPLICATE_PHONE` | 409 | Same last 10 digits (D-125) | `{ customerId, name, field: 'phone' }` | Quick add, profile |
| `DUPLICATE_CATEGORY` / `CATEGORY_IN_USE` | 409 | Category rules (D-80) | `{ productCount }` for IN_USE | Categories tab |
| `LAST_ADMIN` | 409 | Would leave zero active admins | — | Staff page `message` |
| `SELF_CHANGE_NOT_ALLOWED` | 409 | Admin changes their own role or status (D-81) | — | Staff page `message` |
| `CURRENCY_LOCKED` | 409 | Currency change after the first order | — | Settings |
| `INVOICE_NUMBER_TOO_LOW` | 409 | `nextNumber` below the next unissued number | `{ min }` | Settings |
| `STALE_VERSION` | 409 | `version` mismatch | `{ current }` | Product form, Settings |
| `WISHLIST_CLAIMED` | 409 | Already claimed | `{ claimedBy, claimedAt, orderId? }` | Wishlist loader |
| `IDEMPOTENCY_KEY_REUSED` **new B0** | 409 | Same key, different body | — | `message` (client bug) |
| `REQUEST_IN_PROGRESS` **new B0** | 409 | Same key still processing | `{ retryAfterSec: 1 }` | Client retries with the same key |
| `INVITE_INVALID` / `INVITE_USED` / `INVITE_EXPIRED` | 410 | Token unknown or wrong purpose / used / expired | — | `TokenStatus` card (`INVITE_USED` was missing from the old contract, §5 #2) |
| `WISHLIST_EXPIRED` | 410 | Past TTL | — | Wishlist loader |
| `PAYLOAD_TOO_LARGE` **new B0** | 413 | Body over the limit | `{ maxBytes }` | `message` |
| `RATE_LIMITED` | 429 | See §3 limits | `{ retryAfterSec }` + `Retry-After` | Login and forgot-password countdowns; kiosk PIN lock |
| `INTERNAL` | 500 | Unexpected | `{ requestId }` | Error state, "Try again" |
| `SERVICE_UNAVAILABLE` **new B0** | 503 | Database unreachable, or `MAINTENANCE_MODE=1` | `{ retryAfterSec }` | Offline/maintenance page |

**The status codes the brief names, mapped to the UI:**
- **401:**
  - `UNAUTHENTICATED` → the session re-check (D-225).
  - `INVALID_CREDENTIALS` stays on the login form.
  - `STEP_UP_REQUIRED` → the step-up modal (gap).
  - `DEVICE_REVOKED` → kiosk pairing (gap).
- **403:** `FORBIDDEN` (and `MFA_ENROLLMENT_REQUIRED`, `BACKDATE_NOT_ALLOWED`, `INVALID_PIN`, `SETUP_TOKEN_INVALID`).
- **409:** the conflict codes above.
- **422: not used** (D-235). Validation stays `400 VALIDATION_FAILED`, which the screens already handle, and the UI never branches on status.
- **429:** `RATE_LIMITED`.

**Auth.js internals.** `too_many_attempts`, `mfa_required`, `mfa_invalid` and `invalid_credentials` are only `CredentialsSignin.code` values inside `authorize()`. `POST /api/auth/login` (§3 B1) converts them to the envelope codes above before anything reaches the client. The UI never sees the lowercase names.

---

## 3. Endpoints by phase

**Column key:**
- **Perm:** permission ([permissions.md §1](permissions.md#1-permissions)).
- **Auth:** S session · D device · S/D either · P public · C cron.
- **Flags:** **K** idempotent · **↑** step-up · **RL** rate limit.
- **Schema:** the export in `src/validators/<file>.ts`, or **new** with the file it goes in.
- **Screens:** IDs from `docs/01-analysis/screen-inventory.md`.

Every response type is in `src/services/types.ts` unless noted.

> Phases follow the owner's phase list (D-250, supersedes the D-228 split). Each heading is one phase prompt.

### B0 Core models, validators, availability query
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/health` | `public` | P | — | `{ ok: true, time }` (pings Mongo, ≤ 500 ms) | `SERVICE_UNAVAILABLE` | — | `OfflineBanner` (switch `useOnline` to poll it, handoff §8) |

Delivered 2026-11-17. B0 has no API of its own; `/api/health` came with the groundwork that was built ahead of schedule (your list puts roles and the audit log in B1).

B0 delivered, without endpoints:
- the core models (Product, Customer, Booking and the rest), constants, date helpers, validators, and `getAvailability()` (`src/server/availability.ts`, D-252)
- `apiRoute`, `requirePageAuth`
- the env schema (`src/server/env.ts`)
- the models
- the `Counter`, `IdempotencyRecord`, `RateLimit` and `AuditLog` writers
- the AES-GCM helper
- the seed script (`buildSeed()` from `src/services/mock/fixtures.ts`)
- the moves to `src/lib/{constants,dates,availability}.ts`

### B1 Security core: login, revocable sessions, roles, audit log, security headers, first-admin setup
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/setup/status` | `public` | P | — | `{ needsSetup }` | — | RL ip 30/min | A-02 |
| POST `/api/setup` | `public` | P | `setupSchema` (auth.ts; token 32+) | `{ ok: true }`, then the client signs in | `SETUP_TOKEN_INVALID`, `SETUP_NOT_AVAILABLE`, `DUPLICATE_EMAIL`, `VALIDATION_FAILED`, `RATE_LIMITED` | RL ip **5/hour**; one transaction with SystemFlag `bootstrap`; audited `setup` (critical) | A-02 |
| POST `/api/auth/login` **(D-230)** | `public` | P | `loginSchema` (B2 adds `mfaCode?`: **new** `loginWithMfaSchema`, 6 digits or a recovery code `xxxx-xxxx`) | `{ session: Session }` and the Auth.js session cookie set | `INVALID_CREDENTIALS`, `RATE_LIMITED { retryAfterSec }` + `Retry-After`, `VALIDATION_FAILED`; B2: `MFA_REQUIRED`, `MFA_INVALID` | Every attempt counts: 5 per hashed email + 30 per IP per 15 min; 10 consecutive wrong passwords lock 30 min (D-264) | A-01 |
| GET `/api/auth/session` | `public` | P | — | `Session` or **204** when signed out: `{ user: { id, name, email, role, mfaEnrolled }, expires }` (`expires` = the earlier of absolute and idle expiry) | — | Doesn't count as activity | `SessionProvider` (polled every 30 s, on focus, on route change, after a 401) |
| POST `/api/auth/signout` | `public` (D-259) | P | — | `204`; clears the cookie; revokes + audits the `AuthSession` when live | — | — | User menu, S-01 |
| GET `/api/me` (prompt) | `session:self` | S | — | `{ id, name, email, role, permissions[] }` | `UNAUTHENTICATED` | — | — (no caller yet) |

Delivered 2026-11-17 (B1). Rules, tests and the differences from the B1 prompt: [security.md](security.md).

**Security headers (not endpoints, done):** a per-request nonce `Content-Security-Policy` from `src/proxy.ts` (root layout `force-dynamic`, D-260); `next.config.ts` adds `Strict-Transport-Security` (2 years, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` (camera self only), no `X-Powered-By`. `requirePageAuth` is wired into the `(admin)`/`(pos)` layouts and every protected page; B1 audits sign-in, setup, session revocation and permission denials (security.md §8, §12).

**Login internals (D-230, as built in B1, D-258):**
- `POST /api/auth/login` drives Auth.js core (`Auth(request, { raw, skipCSRFCheck })`) with the Credentials provider; Auth.js's own HTTP endpoints are not exposed.
- `authorize()` order (security.md §9): parse → throttle (hashed email, IP) → find user (`burnPasswordCheck` if unknown) → lock check → verify (atomic failure count, lock at 10) → `status === 'active'` → (B2: TOTP) → create the `AuthSession` with a random 32-byte `sid` (only `sha256(sid)` stored) → return `{ id, role, sid }`.
- The JWT holds only `sub`, `role`, `sid`. `sv`, `mfa` and `stepUpAt` live in the database and are checked on every request (D-265).
- Failures throw `CredentialsSignin` (`credentials` → `INVALID_CREDENTIALS`, `too_many_attempts` → `RATE_LIMITED`).
- `live.ts` implements `AuthClient` against these routes; the screens don't change.

### B2 Staff invites, password reset, admin two-factor, device management, store settings
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/invites/[token]?purpose=invite\|reset` | `public` | P | token (path), purpose (query) | `TokenInfo { email, name, purpose, expiresAt }` | `INVITE_INVALID`, `INVITE_USED`, `INVITE_EXPIRED`, `RATE_LIMITED` | RL ip 30/15 min | A-03, A-05 |
| POST `/api/invites/[token]/accept` | `public` | P | invite: `acceptInviteSchema`; reset: `resetPasswordSchema` | invite: `{ email }`, then the client signs in; reset: `{ email }` (no sign-in) | the three `INVITE_*`, `VALIDATION_FAILED`, `RATE_LIMITED` | RL ip 10/15 min; bumps `sessionVersion` on reset; clears the login lockout; audited `user.invite.accept` / `user.password.reset` | A-03, A-05 |
| POST `/api/password-reset` | `public` | P | `forgotPasswordSchema` | always `202 { sent: true }`; emails `password-reset` only to an active user | `RATE_LIMITED` | RL email 3/15 min, ip 10/15 min | A-04 |
| POST `/api/access-requests` | `public` | P | `accessRequestSchema` | always `202 { sent: true }`; emails `access-request` to every active admin unless the email has an account (D-344) | `RATE_LIMITED` | RL email 1/24 h, ip 5/h | A-06 |
| POST `/api/auth/mfa/enroll` | `session:self` | S | — | `{ secret (base32), otpauthUrl }`; the secret is stored encrypted as **pending** | `INVALID_TRANSITION` (already enrolled) | RL user 10/h | **Gap:** `/account/security` |
| POST `/api/auth/mfa/enroll/verify` | `session:self` | S | **new** `mfaCodeSchema` (auth.ts) `{ code }` | `{ recoveryCodes: string[10] }` (shown once); session gets `mfa: true` | `MFA_INVALID`, `INVALID_TRANSITION` | RL user 10/15 min; audited `user.mfa.enable` | **Gap** |
| POST `/api/auth/mfa/recovery-codes` | `session:self` | S | — | `{ recoveryCodes }` (replaces the old ones) | — | ↑; audited | **Gap** |
| DELETE `/api/auth/mfa` | `session:self` | S | — | `204` | `FORBIDDEN` (Admin, D-231) | ↑; audited `user.mfa.disable` | **Gap** |
| GET `/api/users` | `users:manage` | S | `{ status?, role? }` + Page (**new** `userListQuerySchema`, user.ts) | `Paged<UserDTO>` (+ `mfaEnrolled`) | — | — | AD-06 |
| GET `/api/users/directory` | `users:read_directory` | S | — | `{ users: StaffDirectoryEntry[] }`: active only; `{ id, name, role }`; never email | — | — | P-03 "Closed by" |
| POST `/api/users` | `users:manage` | S | `inviteUserSchema` (`phone` **required**, `+` and country code, D-322) | `{ user, invite: InviteLink }` (the link is returned once, emailed and sent on WhatsApp; `invite.whatsapp` = `sent \| failed \| off`, D-320) | `DUPLICATE_EMAIL`, `VALIDATION_FAILED` | audited `user.invite` | AD-06 |
| DELETE `/api/users/[id]` | `users:manage` | S | — | `204`. Never accepted → the row goes; otherwise email, phone, password, MFA and links are erased, the name kept for history, sessions end, the person leaves every list (D-321) | `SELF_CHANGE_NOT_ALLOWED`, `LAST_ADMIN`, `NOT_FOUND` | ↑; audited `user.delete` | AD-06 |
| PATCH `/api/users/[id]` | `users:manage` | S | `updateUserSchema` | `{ user }`; a role or status change bumps `sessionVersion` | `LAST_ADMIN`, `SELF_CHANGE_NOT_ALLOWED`, `INVALID_TRANSITION`, `NOT_FOUND` | ↑ when role or status changes; audited `user.role`, `user.status` | AD-06 |
| POST `/api/users/[id]/invite` | `users:manage` | S | `sendInviteSchema` | `InviteLink` (rotates the token; an invite also goes on WhatsApp, with `whatsapp`) | `INVALID_TRANSITION`, `NOT_FOUND` | RL user 20/h; audited | AD-06 |
| DELETE `/api/users/[id]/invite` | `users:manage` | S | — | `204` | `NOT_FOUND` | audited | AD-06 |
| POST `/api/users/[id]/mfa/reset` | `users:manage` | S | — | `{ user }`; clears TOTP and bumps `sessionVersion` | `NOT_FOUND`, `SELF_CHANGE_NOT_ALLOWED` | ↑; audited `user.mfa.reset` | **Gap:** AD-06 menu item |
| GET `/api/me/sessions` | `session:self` | S | — | `{ items: [{ id, current, createdAt, lastSeenAt, device: 'Chrome on macOS', ipCity? }] }` | — | — | **Gap:** `/account/security` |
| DELETE `/api/me/sessions/[sid]` | `session:self` | S | — | `204` | `NOT_FOUND` | audited `session.revoke` | **Gap** |
| POST `/api/me/sessions/revoke-others` | `session:self` | S | — | `{ revoked }` | — | audited | **Gap** |
| POST `/api/auth/step-up` | `session:self` | S | **new** `stepUpSchema` (auth.ts) `{ password, mfaCode? }` (`mfaCode` required when enrolled) | `{ stepUpUntil }`; updates the JWT's `stepUpAt` through Auth.js `update()` | `INVALID_CREDENTIALS`, `MFA_INVALID`, `RATE_LIMITED` | RL user 5/15 min | **Gap:** step-up modal |
| GET `/api/settings/public` | `public` | P | — | `PublicSettings { storeName, currency, currencyMinorDigits, timezone, locale, termsVersion }` | — | cached 60 s | `StoreProvider` (all admin and POS screens) |
| GET `/api/settings/pos` | `settings:read_pos` | S | — | `PosSettings` | — | — | P-01, P-03, AD-11d / P-07 dialogs |
| GET `/api/settings` | `settings:read` | S | — | `StoreSettings` (`storeSettingsSchema` shape; `kiosk.exitPinSet`, never the PIN) | — | — | AD-08, AD-03, AD-04, AD-13 |
| PATCH `/api/settings` | `settings:write` | S | `storeSettingsUpdateSchema` | `StoreSettings` | `STALE_VERSION`, `VALIDATION_FAILED`, `CURRENCY_LOCKED`, `INVOICE_NUMBER_TOO_LOW` | ↑ on **every** save (B2 prompt, D-273); audited `settings.update` (before/after, PIN redacted) | AD-08 |
| GET `/api/auth/mfa` **(B2 addition)** | `session:self` | S | — | `MfaStatus { enabled, required, enabledAt?, recoveryCodesLeft }` | — | — | `/account/security` |
| POST `/api/auth/password/change` **(B2 prompt)** | `session:self` | S | **new** `changePasswordSchema` `{ currentPassword, password, confirm }` | `204`; every other session revoked | `VALIDATION_FAILED` (`currentPassword` wrong, breached, policy), `RATE_LIMITED` | RL user 5/15 min; audited `user.password.change`; emails `password-changed` | `/account/security` |
| POST `/api/users/[id]/unlock` **(B2 prompt)** | `users:manage` | S | — | `{ user }` | `NOT_FOUND` | audited `user.unlock` | AD-06 |
| POST `/api/users/[id]/sign-out` **(B2 prompt)** | `users:manage` | S | — | `{ revoked }`; bumps `sessionVersion` | `NOT_FOUND` | audited `session.revoke` (admin) | AD-06 |

Delivered 2026-11-17 (B2). As built (security.md §17–§23, D-269–D-280):
- `POST /api/invites/[token]/accept` takes **`acceptTokenSchema`** `{ purpose: 'invite', name, password, confirm } | { purpose: 'reset', password, confirm }`; `GET /api/invites/[token]` masks the email (D-271); reset links last **30 minutes** (D-272).
- Recovery codes are `xxxxx-xxxxx` (D-275); sign-in and step-up take either as `mfaCode`. `stepUpAt` lives on the AuthSession (this device), valid **5 minutes** (D-273).
- `Session.user` gains `mfaRequired`; `UserDTO` gains `mfaEnrolled`, `lockedUntil`.
- `UserDTO` gains `phone?` (D-322); `InviteLink` gains `whatsapp?` for invites (D-320). A deleted person (D-321) answers `NOT_FOUND` on every `/api/users/[id]*` route.
- New passwords are checked against breaches (HIBP k-anonymity, fails open, D-276).

**Revocation (D-233; since B1 every request re-checks, D-265).**
- The `jwt` callback re-reads `User.{status, sessionVersion, role, mfa.enabled}` and `AuthSession.revokedAt` at most every 60 s (`token.checkedAt`).
- A mismatch returns `null`, so the session ends. The next API call gets `401 UNAUTHENTICATED`, which opens the session-expired modal.
- This keeps the AD-06 promise: "any open session ends within a minute".

### B3 Inventory APIs, safe image uploads, barcode lookup
Delivered 2026-11-17 (D-281–D-290). Handlers in `src/server/{products,categories,uploads,images,storage,product-availability}.ts`; tests `src/server/b3-inventory.server-test.ts`.

| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/categories` | `categories:read` | S | — | `{ items: CategoryDTO[] }` by name; `productCount` leaves archived products out | — | — | AD-02/03/04/08 |
| POST `/api/categories` | `categories:write` | S | `categoryInputSchema` | `{ category }` | `DUPLICATE_CATEGORY` (ignoring case), `VALIDATION_FAILED` | audited `category.create` | AD-08 |
| PATCH `/api/categories/[id]` | `categories:write` | S | `categoryInputSchema` | `{ category }` | `DUPLICATE_CATEGORY`, `NOT_FOUND` | audited `category.update` | AD-08 |
| DELETE `/api/categories/[id]` | `categories:write` | S | — | `204` | `CATEGORY_IN_USE { productCount }` (archived products count), `NOT_FOUND` | audited `category.delete` | AD-08 |
| GET `/api/products` | `products:read` | S | `productListQuerySchema` (product.ts): `q` (name, SKU or barcode, literal), `category, mode, status, size, colour` (case-insensitive), `availableFrom`+`availableTo` (both or neither, ≤ 400 days), `ids` (≤ 100) + Page (≤ 100) | `Paged<ProductDTO>` by name; `costPrice` only with `products:read_cost` | `VALIDATION_FAILED` | — | AD-02, AD-05, P-01 search and refresh, admin search |
| GET `/api/products/[id]` | `products:read` | S | — | `{ product }` + `ETag: "<version>"` | `NOT_FOUND` | — | AD-04, AD-04e |
| POST `/api/products` | `products:write` | S | `productCreateSchema` | `{ product }` | `DUPLICATE_SKU`, `DUPLICATE_BARCODE` (`{ productId, field }`), `VALIDATION_FAILED` (also a missing category), `UPLOAD_INVALID` (a photo that isn't one of our `products/<32 hex>.webp` keys, D-288) | audited `product.create` (transaction) | AD-03 |
| PATCH `/api/products/[id]` | `products:set_out_of_service` on the route; `products:write` unless the body is only `status: 'out_of_service'` + `reason` + `version` (+ `confirmFutureBookings`) | S | `productUpdateSchema` + optional `If-Match: "<version>"` (must equal `version`, D-283) | `{ product }` + `ETag` | `STALE_VERSION { current }`, `DUPLICATE_*`, `STOCK_BELOW_BOOKED`, `PRODUCTS_HAVE_BOOKINGS`, `UPLOAD_INVALID`, `FORBIDDEN`, `VALIDATION_FAILED` (merged product breaks the form rules) | audited in the same transaction: `product.price`, `.deposit`, `.stock`, `.buffer` (before/after), `.archive`/`.activate`/`.out_of_service`/`.lost` (+ reason), `product.update` (field names); stock, status, buffer or rentable changes bump `availabilityRev` | AD-04e, AD-04 actions, P-01 "out of service" |
| DELETE `/api/products/[id]` *no UI* (prompt) | `products:delete` (Admin) | S | `?hard=true&confirmFutureBookings=true` | archive → `{ product }`; hard → `204` and its photos deleted | `PRODUCTS_HAVE_BOOKINGS`, **new** `PRODUCT_IN_USE { bookingCount, orderCount, wishlistCount }`, `NOT_FOUND` | **↑**; audited `product.archive` / `product.delete` | gap (D-286) |
| POST `/api/products/bulk` | `products:write` | S | `productBulkSchema` | `ProductBulkResult` | `PRODUCTS_HAVE_BOOKINGS`, `NOT_FOUND` (category) | one transaction; audited per product | AD-02, AD-04 |
| GET `/api/products/by-barcode/[code]` | `products:read` | S | code (path; trimmed, upper-cased, then `BARCODE_PATTERN`) | `{ product }` | `UNKNOWN_BARCODE { code }` (also for a malformed code) | — | P-01 scan, AD-03 |
| GET `/api/products/facets` | `products:read` | S | — | `ProductFacets` | — | — | AD-02, AD-03 |
| GET `/api/products/labels` (prompt) | `products:read` | S | `?ids=` (1–100) | `{ items: ProductLabel[] }` in the order asked | `VALIDATION_FAILED` | — | AD-05 (service `products.labels`; the page still uses `list({ ids })`, D-287) |
| GET `/api/products/[id]/availability` (**moved from B5**, D-282) | `products:read` | S | `availabilityQuerySchema` (≤ 400 days) | `ProductAvailability` | `NOT_FOUND`, `VALIDATION_FAILED` | — | AD-04 timeline, P-01 date picker, P-10 |
| POST `/api/availability/check` (**moved from B5**, D-282) | `availability:check` | S | `availabilityCheckSchema` | `AvailabilityCheckResult` (advisory; no lock; `checkCart()` on the stored bookings) | `VALIDATION_FAILED` | RL user 240/min | P-01 cart lines |
| POST `/api/uploads/presign` | **new** `uploads:create` on the route; the kind's own permission (`uploads:product_image`, `uploads:booking_photo`, `customers:id_proof_upload`) in the handler | S | `uploadPresignSchema` (**new** `src/validators/upload.ts`): `{ kind, contentType, size, customerId? }` | `{ uploadId, url, fields, expiresAt }` | `VALIDATION_FAILED` (type, > 5 MB), `FORBIDDEN`, `NOT_FOUND` (customer) | RL user 60/h | AD-03, AD-04e, P-08, P-09, AD-12d |
| POST `/api/uploads/[uploadId]/complete` | as above | S | — | product: `{ image: { url, placeholder } }`; booking photo: `{ image: { key, url } }` (`url` presigned 15 min) | `UPLOAD_INVALID { reason: unknown \| used \| kind \| missing \| size \| type \| decode }` | RL user 60/h; single use; creator only | as above |

**Uploads (D-284, D-285, D-378).** The signed POST goes to Cloudinary, private (`authenticated`) `tmp/<uploadId>` (signature: that public ID, raw, no overwrite). `complete` reads the object back (at most 5 MB + 1 byte), checks the magic number against the presigned type, decodes it with sharp (≤ 40 MP), re-encodes to WebP (auto-orient, ≤ 2400 px on the long side, quality 82, first frame, **no EXIF/GPS/XMP/ICC**), writes `products/<random>.webp` as a public image (Cloudinary CDN) or `booking-photos/<random>.webp` as a private one, and always deletes the raw object. ID proofs complete through B4's `POST /api/customers/[id]/id-proofs`. Without Cloudinary settings outside production, a local folder stands in (`.data/storage`, dev-only `/api/dev/storage/*`, signed policies); production requires `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.

### B4 Customers: encrypted personal data, audited ID-proof access
Delivered 2026-11-18 (D-291–D-297). Handlers in `src/server/{customers,customer-pii,id-proofs,booking-money,customer-migration}.ts`; tests `src/server/b4-customers.server-test.ts`.

| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/customers` | `customers:read` | S | `customerListQuerySchema` (customer.ts): `q` (part of a name; a whole phone, 7+ digits, exact on the last 10; a whole email, exact), `filter` + Page | `Paged<CustomerListItem>` by name; phone/email **masked**, `contactMasked: true`; merged and erased records left out | `VALIDATION_FAILED` | — | AD-12, P-13, P-01 customer search, P-02 phone match, admin search |
| POST `/api/customers` | `customers:write` | S | `customerCreateSchema` | `{ customer }` (masked) | `DUPLICATE_PHONE { customerId, name, field }` (lookup, then the unique index if a race wins), `VALIDATION_FAILED` | audited `customer.create` (`meta.fields`) in the transaction | P-01 quick add, P-13 |
| GET `/api/customers/[id]` | `customers:read` | S | — | `CustomerProfile` (masked; ID proofs as metadata; money from the stored ledger, `booking-money.ts`) | `NOT_FOUND` (also merged) | — | AD-12d, P-14 |
| PATCH `/api/customers/[id]` | `customers:write` | S | `customerUpdateSchema` (+ `address`) | `CustomerProfile` | `DUPLICATE_PHONE`, `VALIDATION_FAILED`, `NOT_FOUND`, `INVALID_TRANSITION` (erased) | audited `customer.update` (`meta.fields`, never values); same number in another format keeps its index | AD-12d |
| GET `/api/customers/[id]/contact` **(prompt)** | **new** `customers:read_pii` | S | — | `CustomerContact { phone?, email?, address? }` (full) | `NOT_FOUND` | RL user 120/h; audited `customer.contact.view` **critical, before** the values (no row, no values) | AD-12d Contact card "Show" / "Edit" |
| GET `/api/customers/[id]/duplicates` | `customers:read` | S | — | `{ items: DuplicateSuggestion[] }` (blind indexes, legacy copies included) | `NOT_FOUND` | — | AD-12d |
| GET `/api/customers/[id]/bookings` **(prompt)** | `bookings:read` | S | Page | `Paged<BookingSummary>`, newest start first | `NOT_FOUND` | — | — (the profile carries them too) |
| POST `/api/customers/[id]/id-proofs/presign` **(prompt)** | `customers:id_proof_upload` | S | `idProofPresignSchema` `{ contentType: jpeg\|png\|pdf, size ≤ 5 MB }` | `{ uploadId, url, fields, expiresAt }` (private `tmp/`, 5 min) | `VALIDATION_FAILED`, `NOT_FOUND` | RL user 60/h | AD-12d (the generic `/api/uploads/presign` kind `id_proof` works the same) |
| POST `/api/customers/[id]/id-proofs` | `customers:id_proof_upload` | S | `idProofCompleteSchema` `{ uploadId, kind, fileName? }` | `{ idProof: IdProofDTO }` (never a URL or key) | `UPLOAD_INVALID { reason: unknown \| used \| missing \| size \| type \| decode \| active }`, `NOT_FOUND` | RL user 60/h; single use, creator + this customer only; images → WebP without metadata, PDFs refused with scripts/launch/attachments; audited `customer.id_proof.add` | AD-12d |
| GET `/api/customers/[id]/id-proofs/[proofId]` | `customers:id_proof_view` **+ `customers:read_pii`** | S | — | `{ url, expiresAt }`: presigned GET, **5 min**, inline, no-store | `NOT_FOUND`, `FORBIDDEN` | RL user 30/h; audited `customer.id_proof.view` **critical, before** the link | AD-12d |
| DELETE `/api/customers/[id]/id-proofs/[proofId]` | `customers:id_proof_delete` | S | — | `204`; record + audit in one transaction, then the file | `NOT_FOUND` | ↑; audited `customer.id_proof.remove` | AD-12d |
| POST `/api/customers/[id]/merge` *no UI* | `customers:merge` | S | `customerMergeSchema` `{ intoId }` | `CustomerProfile` (the survivor) | `NOT_FOUND`, `INVALID_TRANSITION` (same id, erased) | ↑; one transaction; audited `customer.merge` | AD-12d merge (stub, G-09) |
| DELETE `/api/customers/[id]` *no UI* | `customers:delete` | S | — | `204`: erasure (D-295) | `NOT_FOUND`, `INVALID_TRANSITION { from: open_booking \| money_outstanding }` | ↑; audited `customer.delete`; repeat = 204 | P-14 (gap G-09) |

**Encryption (D-291).** Phone, email, address and ID-proof storage keys are AES-256-GCM per customer and field; the name, measurements and notes stay plaintext (the B4 prompt narrows the list this contract guessed). Lookups: `phoneIndex` (unique), `legacyPhoneIndex`, `emailIndex`. Name search is a literal, case-insensitive "contains" on the plaintext name; partial phone or email search is not possible.

### B5 Booking engine: no double-booking under parallel checkouts, no duplicates on retry, payments ledger
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| ~~POST `/api/availability/check`~~ | — | — | — | **Shipped in B3** (D-282) | — | — | — |
| ~~GET `/api/products/[id]/availability`~~ | — | — | — | **Shipped in B3** (D-282) | — | — | — |
| POST `/api/orders/quote` *no UI* | `orders:create` | S | `bookingCreateSchema` without payments | `{ sale?: totals, rental?: totals, depositDue }`, priced on the server | same validation as checkout, no lock | RL user 120/min | P-03 (gap: the POS prices client-side with the same `pricing.ts`) |
| POST `/api/orders` | `orders:create` (+ `orders:discount_any`, `bookings:backdate` conditionally) | S | `bookingCreateSchema` | `CheckoutResult` | `BOOKING_CONFLICT`, `STOCK_INSUFFICIENT`, `PRODUCT_UNAVAILABLE`, `PRODUCT_NOT_SELLABLE/RENTABLE`, `BACKDATE_NOT_ALLOWED`, `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE`, `FORBIDDEN` (discount over cap, inactive `salesStaffId`), `WISHLIST_CLAIMED`, `VALIDATION_FAILED` | **K**; transaction (handoff §5, [booking-state-machine.md §3](booking-state-machine.md)); audited `order.create`, `booking.create`, `payment` | P-03 |
| GET `/api/orders` | `orders:read` | S | **new** `orderListQuerySchema` (booking.ts): `from, to, createdBy, status, kind, q` + Page | `Paged<OrderSummary>` | — | — | P-05, admin search |
| GET `/api/orders/[id]` | `orders:read` | S | — | `{ order: OrderDTO, payments, bookings }` | `NOT_FOUND` | — | P-01 confirmation, P-05 drawer, AD-11i |
| POST `/api/orders/[id]/payments` | `orders:payment` | S | `orderPaymentSchema` | `{ payment, balanceDue, receipt? }` | `PAYMENT_METHOD_INVALID`, `PAYMENT_EXCEEDS_BALANCE`, `INVALID_TRANSITION`, `NOT_FOUND` | **K**; audited `payment` | AD-11d / P-07 |
| POST `/api/orders/[id]/refunds` | `orders:refund` | S | `refundSchema` | `{ payment, order }` | `REFUND_EXCEEDS_PAID`, `DEPOSIT_REFUND_EXCEEDS_HELD`, `FORBIDDEN`, `NOT_FOUND` | **K** ↑; audited `refund` / `deposit.refund` | AD-11d refund dialog |
| POST `/api/orders/[id]/void` *no UI* | `orders:void` | S | **new** `voidSchema` `{ reason }` | `{ order }`; number kept, reserved bookings cancelled (E26) | `INVALID_TRANSITION` | **K** ↑; audited `order.void` | gap |
| GET `/api/bookings` | `bookings:read` | S | **new** `bookingListQuerySchema`: `status, due, from, to, productId, customerId, q, period` + Page | `Paged<BookingSummary>` (balances included for Staff too: they collect them) | — | — | AD-11, P-06, P-12, AD-01 recent, AD-04 history |
| GET `/api/bookings/counts` | `bookings:read` | S | the list filters minus status, period and page | `BookingCounts` | — | — | AD-11, P-06 |
| GET `/api/bookings/[id]` | `bookings:read` | S | — | `BookingDetailResponse`; photo URLs presigned per response (15 min) | `NOT_FOUND` | — | AD-11d, P-07, AD-11i, booking drawer, P-01 confirmation |
| PATCH `/api/bookings/[id]` | `bookings:notes` | S | `bookingNotesSchema` | detail | `NOT_FOUND`, `VALIDATION_FAILED` | audited `booking.notes` | AD-11d |
| PATCH `/api/bookings/[id]/dates` *no UI* (T2) | `bookings:edit_dates` (+ `bookings:edit_dates_backward`) | S | **new** `bookingDatesSchema` `{ lines: [{ lineIndex, startDate, endDate }], reason }` | detail | `BOOKING_CONFLICT`, `INVALID_TRANSITION`, `FORBIDDEN` | **K**; lock + re-check; audited `booking.date_edit` | gap |
| POST `/api/bookings/[id]/pickup` | `bookings:pickup` (+ `bookings:override_balance` when `overrideBalance`) | S | `pickupSchema` (`photos` = upload keys) | detail + `payments` (+ `receipt`) | `INVALID_TRANSITION`, `PICKUP_BALANCE_DUE`, `PICKUP_TOO_EARLY`, `FORBIDDEN`, `PAYMENT_*`, `UPLOAD_INVALID` | **K**; conditional update `{status:'reserved'}`; early pickup re-checks under lock; audited `booking.pickup` | P-08 |
| POST `/api/bookings/[id]/return` | `bookings:return` (+ `bookings:override_late_fee`, `bookings:backdate`) | S | `returnSchema` (`dryRun` → `{ quote }`, no key needed) | `ReturnResult` | `INVALID_TRANSITION`, `DEPOSIT_REFUND_EXCEEDS_HELD`, `BACKDATE_NOT_ALLOWED`, `FORBIDDEN`, `UPLOAD_INVALID` | **K** (unless `dryRun`); conditional update `{status:'picked_up'}`; audited `booking.return`, `product.out_of_service`, `product.lost` | P-09 |
| POST `/api/bookings/[id]/extend` | `bookings:extend` | S | `extendSchema` (`dryRun` → `{ quote }`) | detail + `quote` (+ `receipt`) | `BOOKING_CONFLICT { lines, latestEnd, currentEnd, requestedEnd }`, `INVALID_TRANSITION`, `VALIDATION_FAILED` | **K** (unless `dryRun`); lock + re-check with `excludeBookingId`; audited `booking.extend` | P-10 |
| POST `/api/bookings/[id]/cancel` | `bookings:cancel` (**Admin**, B5 D-302; + `bookings:cancel_after_start`; + `orders:refund` with refunds) | S | `cancelSchema` | detail | `INVALID_TRANSITION`, `FORBIDDEN`, `REFUND_EXCEEDS_PAID`, `DEPOSIT_REFUND_EXCEEDS_HELD` | **K**; conditional update; audited `booking.cancel` | P-11 |
| POST `/api/bookings/[id]/complete` | `bookings:complete` | S | `completeSchema` (`note` required when cleaning ends early) | detail | `INVALID_TRANSITION`, `VALIDATION_FAILED` | conditional update; audited `booking.complete` | AD-11d "Mark cleaned" |

**Checkout rules on the server:**
- Prices, deposits, buffers, discounts (cap `staffMaxDiscountPercent` for staff), tax and the payment split are all recomputed with `src/lib/pricing.ts`.
- Each booking line snapshots `unitPrice`, `depositAmount`, `bufferDays`, `priceUnit`, `rentalDays` and `lineTotal`.
- Each order snapshots `termsVersion` and `totals.taxRate { label, percentBp }`.
- `salesStaffId` must be an active user. A `wishlistCode` must be claimed by this actor or still open.

Booking photos use `POST /api/uploads/presign` with `kind: 'booking_photo'` (B3 endpoint). The B5 work is the private-bucket handling and the presigned URLs in booking responses.

**As built (B5, 2026-11-18).** All rows above, plus the prompt's additions (D-298–D-316):
- `POST /api/orders` answers **201**. Loser of a race: `409 BOOKING_CONFLICT` "<item> is no longer available for these dates." `{ lines }`. Order lock = `$inc availabilityRev` per product (sorted) inside `withTransaction` (D-299).
- `POST /api/orders/quote` body `orderQuoteSchema` `{ customerId?, lines, backdateReason? }` → `OrderQuote { sale?, rental?, depositDue, minPayNow, availability: { ok, today, lines[] with nextAvailableStart } }`; availability is reported, not thrown (D-303).
- `GET /api/bookings` adds `orderId` (prompt); `GET /api/bookings?from&to` is the calendar data (the prompt's `GET /api/calendar`).
- Every action after checkout takes the order lock (`Order.ledgerRev`) and records `actor:key` in `Order.opKeys` (D-300). `dryRun` on return/extend needs no key (D-315).
- Cancel is Admin-only and asks for a step-up when it refunds (D-302). Refunds and void: Admin + step-up + key.
- Photos: `pickup.photos` / `lines[].photos` are keys `booking-photos/<hex>.webp` the same user completed in the last hour (`UPLOAD_INVALID` otherwise); responses carry 15-minute links (D-304).
- Not built: the confirmation and cancellation emails (B7, `EmailLog`).

### B6 Kiosk tablet pairing, public catalogue, wishlist codes
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| GET `/api/devices` | `devices:manage` | S | — | `{ items: DeviceDTO[] }` (**new** type: `{ id, name, pairedAt?, lastSeenAt?, revokedAt?, pairingPending }`) | — | — | AD-07 (gap) |
| POST `/api/devices` | `devices:manage` | S | **new** `deviceCreateSchema` (**new** `src/validators/device.ts`) `{ name }` | `{ device, pairingCode (8 digits), expiresAt (now + 10 min) }` | `VALIDATION_FAILED` | ↑; audited `device.create` | AD-07 (gap) |
| POST `/api/devices/pair` | `public` | P | **new** `devicePairSchema` `{ code }` | `{ device: { id, name } }` + `Set-Cookie: tbv_device` (32 random bytes, base64url; httpOnly, Secure, SameSite=Strict, Path=/, Max-Age 400 d); only the SHA-256 hash is stored | `PAIRING_CODE_INVALID`, `RATE_LIMITED` | RL ip 5/15 min; audited `device.pair` | K-01 (gap) |
| PATCH `/api/devices/[id]` | `devices:manage` | S | `{ name }` | `{ device }` | `NOT_FOUND` | audited | AD-07 (gap) |
| DELETE `/api/devices/[id]` | `devices:manage` | S | — | `204`; sets `revokedAt` | `NOT_FOUND` | ↑; audited `device.revoke` | AD-07 (gap) |
| GET `/api/kiosk/settings` | `kiosk:read` | S/D (Admin preview) | — | `KioskSettings` | `DEVICE_REVOKED` | — | every kiosk screen |
| GET `/api/kiosk/catalogue` | `kiosk:read` | S/D | `kioskCatalogueQuerySchema` | `Paged<KioskProductDTO>` (active + `showOnKiosk` + `usableQty > 0`; prices omitted when `showPrices` is off; no stock counts, no cost) | `DEVICE_REVOKED`, `VALIDATION_FAILED` | — | K-03 (+ page 1 server-rendered, D-227) |
| GET `/api/kiosk/facets` | `kiosk:read` | S/D | — | `KioskFacets` | `DEVICE_REVOKED` | — | K-03 |
| GET `/api/kiosk/featured` | `kiosk:read` | S/D | — | `{ items }` ≤ 6 with a photo | `DEVICE_REVOKED` | — | K-02 |
| GET `/api/kiosk/products/[id]` | `kiosk:read` | S/D | — | `{ product: KioskProductDTO }` | `NOT_FOUND`, `DEVICE_REVOKED` | — | K-04 |
| GET `/api/kiosk/products/[id]/availability` | `kiosk:read` | S/D | `kioskAvailabilityQuerySchema` (≥ today, ≤ 30 days) | `KioskAvailability { from, to, status }` only (D-166) | `VALIDATION_FAILED`, `NOT_FOUND`, `DEVICE_REVOKED` | RL device 60/min | K-04 date check |
| POST `/api/kiosk/wishlists` | `kiosk:wishlist_create` | D | `wishlistCreateSchema` | `WishlistCreated` | `VALIDATION_FAILED { unavailableProductIds }`, `DEVICE_REVOKED` | **K** (scope `(key, deviceId)`); RL device 30/h | K-05 |
| POST `/api/kiosk/exit` | `kiosk:exit` | S/D | `kioskExitSchema` | `{ ok: true }` | `INVALID_PIN { attemptsLeft }`, `RATE_LIMITED { retryAfterSec }` | RL device: 5 wrong → 60 s (D-170); bcrypt `verify` against `kiosk.exitPinHash` (D-368); audited `kiosk.exit` (ok or failed) | kiosk staff exit |
| GET `/api/wishlists?status=open` | `wishlists:handle` | S | `{ status: 'open' }` | `{ items: WishlistQueueEntry[] }` oldest first (reference: `queue()` in `src/lib/dev-wishlist-store.ts`) | — | — | P-02 |
| GET `/api/wishlists/[code]` | `wishlists:handle` | S | code (`WISHLIST_CODE_PATTERN`) | `{ wishlist: WishlistDTO, items: WishlistItem[] }` | `WISHLIST_NOT_FOUND`, `WISHLIST_EXPIRED`, `RATE_LIMITED` | RL user 30 misses/15 min (anti-enumeration) | P-02 loader |
| POST `/api/wishlists/[code]/claim` | `wishlists:handle` | S | — | `{ wishlistId }`; atomic `open → claimed` | `WISHLIST_CLAIMED`, `WISHLIST_EXPIRED`, `INVALID_TRANSITION` | audited `wishlist.claim` | P-02 |
| POST `/api/wishlists/[code]/dismiss` | `wishlists:handle` | S | — | `204` | `INVALID_TRANSITION`, `WISHLIST_EXPIRED` | audited `wishlist.dismiss` | P-02 |

Device lookups: every `device` call hashes the cookie, finds a `KioskDevice` with `revokedAt: null`, and updates `lastSeenAt` at most once every 5 minutes. A miss returns `401 DEVICE_REVOKED`.

**As built (B6, 2026-11-18).** All rows above, plus (D-323–D-333):
- Added `POST /api/devices/[id]/code` (`devices:manage`, ↑, 201 `DevicePairingCode`): a new code for a kiosk; pairing with it replaces the old tablet (D-325). `POST /api/devices` answers **201** `DevicePairingCode { device, pairingCode, expiresAt }`; `DeviceDTO` adds `pairingExpiresAt` and `createdAt`.
- Pairing: code stored as an HMAC, single use by one conditional update; cookie `tbv_device` set twice, `Path=/kiosk` and `Path=/api/kiosk`, `HttpOnly; SameSite=Strict; Max-Age=34560000` (+ `Secure` over https) (D-324). RL 5/15 min per IP + 60/15 min overall; failures audited (D-328).
- `session_or_device` tries the device first (D-330). Kiosk reads answer `Cache-Control: private, max-age=30` (catalogue, facets, featured, product).
- `GET /api/wishlists` masks the phone (`•••• 3456`); `GET /api/wishlists/[code]` returns it in full and audits `wishlist.lookup` (D-323, D-332). Codes are case- and space-insensitive; a malformed code is `WISHLIST_NOT_FOUND`. The holder can claim again (D-326). `WISHLIST_CLAIMED.details.claimedBy` is the person's name.
- Kiosk exit: 5 wrong in 15 min → 60 s lock (D-331). Wishlist TTL default 2 h (D-327).
- Prompt vs contract: §5 #39–#44.

### B7 Invoices and PDFs, email, reminders, reports, audit log API
| Method + path | Perm | Auth | Request | Response | Errors | Flags | Screens |
|---|---|---|---|---|---|---|---|
| POST `/api/emails/test` | `emails:test` | S | **new** `emailTestSchema` (**new** `src/validators/email.ts`) `{ template: EmailTemplateKey, to }` | `{ queued: true, to }` | `VALIDATION_FAILED`, `RATE_LIMITED` | RL user 10/h | AD-13 |
| GET `/api/dashboard` | `dashboard:read` (+ `dashboard:read_money` for money KPIs) | S | — | `DashboardDTO` (money fields omitted without `read_money`) | — | — | AD-01 |
| GET `/api/reports/revenue` | `reports:read` | S | **new** `reportQuerySchema` (**new** `src/validators/report.ts`): `preset \| from&to \| days`, `compare`, `group` | `RevenueReport` | `VALIDATION_FAILED` | — | AD-09, AD-01 chart |
| GET `/api/reports/items` | `reports:read` | S | `reportQuerySchema` | `ItemsReport` | `VALIDATION_FAILED` | — | AD-09 |
| GET `/api/reports/balances` | `reports:read` | S | — | `BalancesReport` | — | — | AD-09 |
| GET `/api/reports/overdue` | `reports:read` | S | `reportQuerySchema` | `OverdueReport` | `VALIDATION_FAILED` | — | AD-09 |
| GET `/api/reports/staff` | `reports:read` | S | `reportQuerySchema` | `StaffReport` | `VALIDATION_FAILED` | — | AD-09 |
| GET `/api/reports/[name]?…&format=csv` | `reports:read` | S | as JSON | `text/csv; charset=utf-8` (BOM, CRLF), `Content-Disposition: attachment; filename="<report>-<from>-to-<to>.csv"`; `src/lib/report-csv.ts` (formula-injection guard) | `VALIDATION_FAILED`, `NOT_FOUND` | audited `report.export` | AD-09 |
| GET `/api/orders/[id]/invoice?format=a4\|thermal&bookingId` | `orders:invoice_pdf` | S | **new** `invoiceQuerySchema` | `application/pdf` from `@react-pdf/renderer` (D-239); `Content-Disposition: inline; filename="<number>.pdf"` | `NOT_FOUND` | RL user 60/h | AD-11i "Download PDF" |
| POST `/api/orders/[id]/email` | `orders:email` | S | **new** `orderEmailSchema` `{ to?, receiptId?, document?: 'invoice' }` | `{ queued: true, to }`: sale → invoice; rental → that receipt or the booking slip; the PDF is attached | `VALIDATION_FAILED`, `NOT_FOUND`, `RATE_LIMITED` | RL user 30/h; audited `order.email` (address not logged) | P-01 confirmation, AD-11i |
| GET `/api/audit` | `audit:read` | S | **new** `auditQuerySchema`: `entity, entityId, actorId, action, from, to` + Page | `Paged<AuditDTO>` | — | — | AD-10 (gap) |
| GET `/api/cron/daily` | `cron:run` | C | — | `{ sent: { [kind]: n }, completed: n }`: reminder emails (D-200; `EmailLog` unique on `kind + bookingId`) and lazy T7a completion | `UNAUTHENTICATED` | Vercel Cron, daily at 04:00 UTC (D-367); acts once the store-local hour is ≥ 09 and today's run hasn't happened (`Counter cron:daily:<day>`) | — |

**As built (B7, 2026-11-19).** All rows above, plus (D-334–D-342):
- `GET /api/reports/[name]` is one dynamic route for the five reports; unknown names are `404`. The B7 prompt's names map onto them (D-337): rentals-by-product, utilisation and top-items → `items` (sorted best first, slowest at the end); outstanding → `balances`; staff-performance → `staff`. Revenue, items, late fees and staff are aggregation pipelines on indexed fields; balances run the invoice maths per booking over the bookings that can still owe or hold money. CSV: `report.export` audited (critical) with the row count.
- `GET /api/orders/[id]/invoice` (D-334): the PDF is rendered on the server (`@react-pdf/layout` + `@react-pdf/render` + `pdfkit`, no React reconciler; Geist font for ₹), stored in the **private** bucket at `documents/<orderId>/<kind>-<id>-<format>.pdf`, and answered with **303** to a 5-minute signed URL, or `{ url, expiresAt, number, filename }` with `Accept: application/json`. Adds `receiptId`. The number is the order's (issued once at checkout); a regeneration overwrites the file and issues nothing.
- `POST /api/orders/[id]/email` (D-335): a **link, not an attachment** (the B7 prompt; stricter than this row's "PDF attached"). A private copy per email, a 7-day signed link `GET /api/documents/[token]` (new, `public`, RL ip 60/15 min, audited `document.open`) that redirects to a fresh 5-minute URL. `VALIDATION_FAILED` on `to` when the customer has no email; `503 SERVICE_UNAVAILABLE` when the provider refuses. Audit holds a keyed hash of the address only.
- `POST /api/emails/test`: `[Test]` subject, sample data, audited `email.test`; `503` when the provider refuses.
- `GET /api/audit` (D-338): the prompt's cursor paging, not page numbers: `?limit≤100&cursor` → `{ items: (AuditDTO & { id, outcome, actorRole?, requestId?, meta? })[], nextCursor }`, newest first over `(at, _id)`. Filters: `actorId`, `actorType`, `action` (`booking.*` prefix), `entity` + `entityId`, `outcome`, `from`/`to` (store days). Read-only: GET is the only method.
- `GET` **and** `POST /api/cron/daily` (D-339; the prompt's `POST /api/cron/reminders`): Bearer `CRON_SECRET`, constant-time; answers `{ ran, reason?, today, sent, duplicate, noAddress, failed, completed }`. `vercel.json` schedules it daily at 04:00 UTC (D-367). Emails once per booking and kind via `EmailLog.dedupeKey` (docs/backend/email.md).
- Event emails added: booking confirmation after checkout, cancellation notice after cancel (both after the response, once per booking), new-device sign-in alert (D-340).
- Counters without yearly reset use one continuous `<series>:all` sequence (D-336).
- Prompt vs contract: §5 #45–#51.

### B8 Security tests, monitoring, database hardening, backups
No new endpoints. Penetration-style tests over every route (auth, IDOR, mass assignment, rate limits, idempotency races), structured-log alerts and uptime on `/api/health`, Atlas hardening (IP access list or private endpoint, least-privilege DB user, TLS, auditing), backups with a restore drill.

**As built (11-19):**
- One endpoint added: `POST /api/customers/search` (`customers:read`; body = the `GET /api/customers` query). `GET /api/customers` now refuses a `q` that is a whole phone number or email (`400 VALIDATION_FAILED` on `q`); the service layer sends those by POST (§5 #52).
- **Step-up:** `POST /api/users` with `role: 'admin'` and `POST /api/users/[id]/invite` with `purpose: 'reset'` answer `401 STEP_UP_REQUIRED` without a recent one (§5 #53). A route whose step-up is always on checks it before validating the body.
- **Every JSON answer** carries `content-disposition: attachment; filename="api.json"` (ASVS 14.4.2).
- **Sessions:** idle 30 min for Staff too. `SessionDTO.user.passwordChangeReason: 'first' | 'breached'` beside `mustChangePassword`: a breached password found at sign-in sends the session to the password form (§5 #54).
- **`POST`/`GET /api/cron/daily`** also answers `overbooked` (the number of products booked beyond stock, logged as `booking.overbooked`).
- **Matrix:** every route's permission, auth kind and step-up is generated into [route-matrix.md](route-matrix.md) and checked as every caller by `b8-matrix.server-test.ts`.

### Go-live: remove the last mocks, seed data, end-to-end tests, deployment, launch checklist
**Cut-over:**
- Set `NEXT_PUBLIC_API_MODE=live` and drop `NEXT_PUBLIC_API_LIVE`.
- The `/api/dev/wishlists*` routes return 404 once kiosk and wishlists are live (`devOnly()`); delete them.
- Back up with Atlas continuous backup and run a restore drill on staging.

**As built (2026-11-23, D-369–D-377):**
- No mode switch at all: services are live only, and the mocks, mock auth and `/api/dev/wishlists*` are deleted. `/api/dev/storage` stays: it is the local Cloudinary stand-in, 404 in production.
- No endpoint changes. Client: one error path (D-372); 403 on a write shows a permission message; 409 offers Reload; field errors stay `400 VALIDATION_FAILED`, and the client also reads 422.
- `npm run db:indexes` refuses a remote database without `MONGODB_MIGRATE_URI`; the Migrate workflow runs it on every deploy (D-375).
- On Vercel the server refuses to start without `TRUST_PROXY=true` (D-374).
- Differences from the go-live prompt:
  - the index script keeps its name (`db-indexes.ts`);
  - the invite page is `/accept-invite/[token]`;
  - PDFs are react-pdf, not Puppeteer (D-239);
  - passwords are bcrypt (D-368);
  - there is no admin two-factor (D-343, D-376).
- Deployment: [deployment.md](deployment.md). Launch: [go-live.md](go-live.md).

### WhatsApp: customer messages (2026-12-04, docs/whatsapp)
Customer emails move to WhatsApp; staff emails stay on email (D-382). Permissions are in [permissions.md](permissions.md).

**Endpoints:**

| Endpoint | Permission | What it does |
|---|---|---|
| `GET /api/notifications` | `notifications:read` | Customer messages, newest first. Query: `status` (a status, `skipped` or `problem`), `type`, `bookingId`, `orderId`, `customerId`, `from`/`to` (store days), page. Answers `Paged<NotificationDTO>`. |
| `GET /api/notifications/stats?month=YYYY-MM` | `notifications:read` | Counts by type for the month: total, delivered, read, failed, skipped, billable. `recentFailed` covers the last 7 days. |
| `GET /api/bookings/[id]/messages` | `notifications:read` | `{ notifications, replies }`. Opening it marks the replies seen. |
| `POST /api/notifications/[id]/resend` | `notifications:resend` | A new message keyed `resend:<id>:<Idempotency-Key>`. The same key replays it; a resend while one is still waiting is `409 CONFLICT { reason: 'already_queued' }`. Answers `201 NotificationDTO`. Audited `notification.resend`. |
| `POST /api/notifications/test` | `notifications:test`, step-up always, 10 an hour | Sends the sample payment-received template to the caller's own `User.phone`. Answers `TestMessageResult`. Audited `notification.test`. |
| `GET /api/notifications/templates` | `settings:read` | Meta's last status per template, from the webhook. |
| `POST /api/customers/[id]/whatsapp` | `customers:write` | Body `{ optIn, phone? }`. Records consent (source `admin`) or a staff opt-out. `400 VALIDATION_FAILED` on `whatsapp.phone` for a number WhatsApp can't use. Answers the profile. Audited `customer.whatsapp.opt_in` / `opt_out`. |
| `POST /api/cron/notifications` | `cron:run` | Sends what is due in the outbox. GET and POST both work. |
| `POST /api/cron/reminders` | `cron:run` | Queues pickup, return and overdue reminders. GET and POST both work. |
| `GET /api/webhooks/whatsapp` | `public` | Meta's handshake: answers `hub.challenge` as text when `hub.verify_token` matches, else `403`. |
| `POST /api/webhooks/whatsapp` | `webhook` | Needs a valid `X-Hub-Signature-256` (else `401`); body up to 3 MB. Handles statuses, replies (STOP opts out) and template status. Answers `{ statuses, messages, optOuts, templates, ignored }`. |

**Changes to existing endpoints:**
- `POST /api/orders` takes an optional `whatsapp: { optIn, phone? }`. It needs `customerId`, and is recorded as POS consent in the checkout transaction.
- Checkout, payments, pickup, the final return, cancel and void queue the matching message in their own transaction and send it after the response.
- `POST /api/orders/[id]/email` answers `409 INVALID_TRANSITION` while the email fallback is off.
- `CustomerDTO.whatsapp` is new: `{ optIn, status, separateNumber, last4?, optInAt?, optInSource?, optOutAt?, optOutReason? }`.
- `PosSettings.whatsapp` is new: `{ enabled, emailFallback, defaultCountry }`.
- `StoreSettings.whatsapp` is a new section (data-model.md).
- `emailSender.reviewUrl` is removed (D-383).
- `/api/cron/daily` now answers `{ ran, reason?, today, completed, reminders, queue }`.

---

## 4. Auth flows checklist (task 4)

| Flow | UI today | Backend (phase) | Codes the UI must handle | Status |
|---|---|---|---|---|
| Login | `LoginForm`: generic error, password cleared, reason banners | `POST /api/auth/login` (B1) | `INVALID_CREDENTIALS`, `RATE_LIMITED { retryAfterSec }` (countdown, fallback 300 s), `VALIDATION_FAILED`, `NETWORK` | ✅ matches |
| Login lockout | "Sign-in paused" countdown + reset link | B1: 5 failures/email/15 min → 5 min; reset clears the lockout | `RATE_LIMITED` (the brief's `too_many_attempts` is internal) | ✅ |
| Two-factor step | **none** | B2: `MFA_REQUIRED` → resubmit with `mfaCode` | `MFA_REQUIRED`, `MFA_INVALID` | ❌ gap G-01 |
| MFA enrolment | **none** | B2: `/api/auth/mfa/enroll*`, recovery codes | `MFA_ENROLLMENT_REQUIRED` (Admin gate), `MFA_INVALID` | ❌ gap G-02 |
| Setup | `SetupForm` | B1 `/api/setup*` + `SETUP_TOKEN` env | `SETUP_TOKEN_INVALID`, `SETUP_NOT_AVAILABLE`, `RATE_LIMITED` | ✅ |
| Accept invite | `AcceptInviteForm` + `TokenStatus` | B2 `/api/invites/*` | `INVITE_INVALID/USED/EXPIRED` (410) | ✅ |
| Forgot / reset password | `ForgotPasswordForm`, `ResetPasswordForm` | B2 `/api/password-reset`, `/api/invites/*` (purpose reset) | `RATE_LIMITED` (fallback 600 s), `INVITE_*` | ✅ |
| Staff invites, resend, revoke, send reset | AD-06 | B2 `/api/users*` | `DUPLICATE_EMAIL`, `LAST_ADMIN`, `SELF_CHANGE_NOT_ALLOWED` (409, message only) | ✅ |
| 403 page | `/unauthorized`, `RequireRole` panel | B1 `requirePageAuth`; API `FORBIDDEN` | `FORBIDDEN` | ✅ |
| Session expiry | `SessionExpiredModal` (admin and POS shells) | B1/B2: 8 h JWT, `sessionVersion`/`sid` check ≤ 60 s | `UNAUTHENTICATED` (401) | ✅ (CSV path doesn't fire the event: G-12) |
| Step-up modal | **none** | B2 `POST /api/auth/step-up`; `stepUp` flag on endpoints | `STEP_UP_REQUIRED` | ❌ gap G-03 |
| Device / session list | **none** | B2 `/api/me/sessions*` | — | ❌ gap G-04 |
| Kiosk pairing, revoke | placeholder `/kiosk/pair`, no AD-07 | B6 `/api/devices*` | `PAIRING_CODE_INVALID`, `RATE_LIMITED`, `DEVICE_REVOKED` | ❌ gaps G-05, G-06 |
| Kiosk exit PIN | `StaffDialogs` | B6 `/api/kiosk/exit` | `INVALID_PIN { attemptsLeft }`, `RATE_LIMITED` | ✅ |

---

## 5. Differences from the frontend contract, and decisions

| # | Frontend expects | This contract | Why / decision |
|---|---|---|---|
| 1 | 01-analysis said `GET /api/auth/session` → `{ id, name, role }` | `{ id, name, email, role, mfaEnrolled }` | `UserMenu` shows the email; MFA gate (D-231) |
| 2 | Token errors listed `INVALID`/`EXPIRED` only | adds `INVITE_USED` (410) | The UI and the mock already handle it (D-59) |
| 3 | Sign-in through `POST /api/auth/callback/credentials` | `POST /api/auth/login`, which wraps Auth.js `signIn()` | Returns the standard envelope with `retryAfterSec` and the MFA codes; Auth.js codes stay internal (D-230) |
| 4 | Multipart uploads to `/api/uploads/product-images`, `/api/uploads/booking-photos`, `/api/customers/[id]/id-proofs` | Presign → direct Cloudinary POST → complete (§1.4) | Vercel's 4.5 MB request cap is below the 5 MB the UI allows; files never pass through functions (D-238). Service-layer change only; the screens keep their callbacks |
| 5 | `bookings.uploadPhoto` → `{ url }`, and the URL is saved in `pickup.photos` / `returnLine.photos` | `{ key, url }`: the form saves the **key**; the server presigns URLs per response | Saving a short-lived URL would break later; a public URL would leak photos (D-159) |
| 6 | Invoice PDF via headless Chrome loading the preview page with the caller's session (handoff §8) | `@react-pdf/renderer` from `src/lib/invoice.ts` models | Vercel; no browser; no session forwarding (D-239) |
| 7 | `DEVICE_REVOKED` never handled on the kiosk | Server returns it on every device call | UI must send the kiosk to `/kiosk/pair` (G-06) |
| 8 | `GET /api/wishlists/[code]` had no limit | RL per user on misses | 30^6 codes; stops guessing |
| 9 | Kiosk exit PIN lockout was mock-only | Server-side per device, PIN hashed with bcrypt (argon2id until D-368) | Security over UI shape |
| 10 | "Any open session ends within a minute" (AD-06 wording) | `jwt` callback re-validates every ≤ 60 s | D-233 |
| 11 | `LAST_ADMIN`, `SELF_CHANGE_NOT_ALLOWED` | 409, as the mock does | — |
| 12 | `http.text()` (CSV) doesn't fire `tbv:unauthenticated`; live `reports.csv` names the file `<report>.csv`, ignoring `Content-Disposition` | Server sends the header; UI follow-up | G-12 |
| 13 | Proxy checks only that `tbv_device` exists | Handlers validate it | The proxy is a UX guard (D-62) |
| 14 | 422 for validation (the brief) | 400 `VALIDATION_FAILED` | The UI handles 400 + code (D-235) |
| 15 | `too_many_attempts`, `mfa_required` (the brief) | `RATE_LIMITED`, `MFA_REQUIRED` in the envelope | Auth.js internals only (§2) |
| 16 | Admin may do everything | Admin without TOTP gets `MFA_ENROLLMENT_REQUIRED` except on auth/MFA/session routes | D-231 |
| 17 | 01-analysis `GET /api/settings` let Staff read a POS subset | Staff use `/api/settings/pos`; `/api/settings` is Admin-only | Matches the screens (only admin pages call it) |
| 18 | `POST /api/labels`, `POST /api/barcodes` (old contract) | Dropped: labels print from the browser (D-112); barcodes are entered or scanned | No caller; regenerate in a later phase if needed (G-10) |
| 19 | Daily email job "at 09:00" | Vercel Cron daily at 04:00 UTC + store-local guard | Cron schedules are UTC; hourly crons need Vercel Pro (D-236, D-367) |
| 20 | B3 prompt: `inventory:read/write/delete` | `products:read/write` (contract) + **new** `products:delete` (Admin) and `uploads:create` (Staff, Admin; the kind's permission is checked inside) | Contract vocabulary; a route-level permission can't depend on the body's kind (D-281) |
| 21 | B3 prompt: presigned **PUT**, 10 MB, `POST /api/uploads/product-images` + `POST /api/products/:id/images` | Presigned **POST** (`complete` enforces the size), **5 MB**, presign + `/api/uploads/[uploadId]/complete` | Stricter; a new product has no id yet (D-103, D-281) |
| 22 | B3 prompt: cursor pagination, `rentable/forSale/active` filters, `POST /api/products/availability` | Page/pageSize (≤ 100) with `total`, `mode`/`status`, `POST /api/availability/check` | The screens page by number and show totals (D-281) |
| 23 | B3 prompt: `If-Match` header | `If-Match` **and** body `version` (must agree); `ETag` on GET/PATCH | Both contracts satisfied (D-283) |
| 24 | B4 prompt: encrypt phone, email, address and ID keys; name, measurements, notes plaintext | As the prompt (this contract had guessed name, measurements and notes encrypted too) | The prompt is the owner's B4 decision; name search needs the plaintext name (D-291) |
| 25 | B4 prompt: `customers:pii:read` | **`customers:read_pii`** (Admin, Staff) | Permission names are `area:action` (route guard); like `products:read_cost` (D-293) |
| 26 | B4 prompt: ID proof view under `customers:pii:read` | `customers:id_proof_view` on the route **and** `customers:read_pii` in the handler | Both must hold: stricter (D-293) |
| 27 | B4 prompt: ID proofs jpeg, png, pdf at 10 MB | JPG, PNG, PDF (WebP dropped) at **5 MB** | Narrower type list (prompt) and smaller size (contract) (D-292) |
| 28 | Contract/D-244: phone index not unique | **Unique** `phoneIndex` + `legacyPhoneIndex` for older duplicates | The prompt; the database refuses racing duplicates (D-294) |
| 29 | B4 prompt: `POST /api/customers/merge` with `customers:delete` | `POST /api/customers/[id]/merge` with `customers:merge` + step-up | Contract path and permission (both Admin-only) (D-297) |
| 30 | Frontend: phone and email in every customer DTO | Masked (`contactMasked`); full values via `customers.contact()` | The prompt; the Contact card reveals or loads them for editing (D-293) |
| 31 | B5 prompt: `POST /api/bookings`, `/api/bookings/quote`, `/api/bookings/:id/{payments,refunds}` | `POST /api/orders`, `/api/orders/quote`, `/api/orders/[id]/{payments,refunds}` (`bookingId` in the body) | Contract paths; a mixed cart makes two orders (D-191) (D-298) |
| 32 | B5 prompt: `POST /api/bookings/:id/transition { to, reason?, condition? }` | One route per action + `TRANSITIONS` table on the server | The screens already call per-action routes with their own bodies (D-298) |
| 33 | B5 prompt: `GET /api/calendar?from&to` | `GET /api/bookings?from&to` | The calendar view's existing call (D-298) |
| 34 | B5 prompt: `Product.bookingVersion`; payment types `payment, deposit_held, deposit_returned…`; `recordedBy` | `availabilityRev`; kinds `sale, rental, deposit, deposit_refund, refund, late_fee, damage_charge, extension_fee` + `direction`; `takenBy` | B0 models, the mocks and the invoice maths use them (D-298) |
| 35 | B5 prompt: same key, different body → 422 | `409 IDEMPOTENCY_KEY_REUSED` | D-235: no 422 |
| 36 | Contract: Staff cancel before the start day | Admin only; step-up when it refunds | B5 prompt, stricter (D-302) |
| 37 | Contract: quote returns totals only | Totals + per-line availability + next free start | B5 prompt, additive (D-303) |
| 38 | `bookings.uploadPhoto` → `{ url }` (multipart) | `{ key, url }` via presign/complete | §5 #5, done (D-304) |
| 39 | B6 prompt: `/api/kiosk/devices*`, `/api/kiosk/pair` | `/api/devices*`, `/api/devices/pair` | Contract paths (D-329) |
| 40 | B6 prompt: cookie scoped to `/kiosk` and `/api/kiosk`; contract: `Path=/` | Two cookies, one per path | Prompt is stricter (D-324) |
| 41 | B6 prompt: 8-character code | 8 digits | Contract and the tablet's numeric keypad (D-324) |
| 42 | B6 prompt: availability `{ available }` | `{ from, to, status }` | Contract; same information (D-329) |
| 43 | B6 prompt: wishlist phone optional, `{ productId, note? }` items; lookup on `bookings:create`; TTL 2 h | Name + phone + mode required (D-184, D-185); `wishlists:handle`; TTL default 2 h | Contract kept except the TTL (prompt, D-327) |
| 44 | Contract: `GET /api/wishlists` returns `phone` | Masked `•••• 3456`; full phone on `GET /api/wishlists/[code]` only | Less personal data on a polled endpoint (D-323) |
| 45 | B7 prompt: `GET /api/bookings/:id/invoice`, `POST /api/bookings/:id/invoice/email` (`bookings:read`) | `GET /api/orders/[id]/invoice?bookingId`, `POST /api/orders/[id]/email` (`orders:invoice_pdf`, `orders:email`) | Contract paths the screens call; a mixed cart has two orders (D-334) |
| 46 | Contract: invoice answers `application/pdf`; email attaches the PDF | Private storage + 303 to a 5-minute signed URL; email carries a 7-day link | The prompt, stricter: no file in a mailbox, links expire (D-334, D-335) |
| 47 | B7 prompt: Puppeteer HTML → PDF | `@react-pdf/layout` + `render` + `pdfkit`, nodes built without React | D-239 (Vercel, no browser); React's server build can't run react-pdf's reconciler (D-334) |
| 48 | B7 prompt: seven report endpoints | Five (`revenue`, `items`, `balances`, `overdue`, `staff`) covering them | The screens' existing calls (D-337) |
| 49 | Contract: `GET /api/audit` with `Page` | Cursor `{ items, nextCursor }` + the prompt's `outcome` filter | The prompt; no screen depends on page numbers yet (G-07) (D-338) |
| 50 | B7 prompt: `POST /api/cron/reminders` with a `CRON_SECRET` header | `GET`/`POST /api/cron/daily`, `Authorization: Bearer` | Vercel Cron sends GET with that header (D-236, D-339) |
| 51 | Contract: `EmailLog` unique on `kind + bookingId` | Unique `dedupeKey`, claimed before sending | Sale thank-yous have no booking; claim-then-send makes "never twice" hold under races (D-339) |
| 52 | Contract: `GET /api/customers?q=<phone or email>` | `POST /api/customers/search` for those; GET takes names only | A phone number or email in a URL lands in platform and proxy logs (ASVS 8.3.1, D-359). Service-layer change only |
| 53 | B2: inviting someone and resending a link need no step-up | Step-up to invite an Admin or to issue a reset link | A stolen Admin session could otherwise mint a new Admin or take over another account without re-entering a password (D-357). `StepUpDialog` already retries |
| 54 | D-343: `mustChangePassword` only for a first sign-in | Also when sign-in finds the password in a breach, with `passwordChangeReason` | ASVS 2.1.7 (D-361) |
| 55 | B1: Staff idle timeout 60 min | 30 min | ASVS 3.3.2 Level 2 (D-360) |
