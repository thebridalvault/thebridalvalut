# Security core (B1) and account security (B2)

How sign-in, sessions, permissions, CSRF, rate limits, the audit log, security headers and first-admin setup work (B1, §1–§16), and how invites, password resets, the first-sign-in password change (D-343), step-up, devices and store settings work (B2, §17–§23), and what proves it. 2026-11-17. Decisions D-255 to D-268 (B1) and D-269 to D-280 (B2) ([DECISIONS.md](../DECISIONS.md)).

Read with: [api-contract.md](api-contract.md) §1 (apiRoute) and §3 B1 (endpoints), [permissions.md](permissions.md) (matrix, screens, audited actions), [data-model.md](data-model.md) §1 and §4.

**The one-line model:** the browser holds an encrypted Auth.js cookie with a random session id. Every API call and every protected page decrypts it on the server, then re-checks the session and the user **in the database**. The proxy only routes; it is never the security boundary.

| # | Topic | Code |
|---|---|---|
| 1 | Configuration | `src/server/env.ts`, `src/instrumentation.ts`, `.env.example` |
| 2 | Database | `src/server/db.ts`, `scripts/db-indexes.ts` |
| 3 | Crypto | `src/server/crypto.ts` |
| 4 | Passwords | `src/server/password.ts`, `src/validators/password.ts`, `src/validators/auth.ts` |
| 5 | Rate limiting | `src/server/rate-limit.ts`, `src/models/RateLimit.ts` |
| 6 | Roles and permissions | `src/lib/auth/permissions.ts` (client-safe), `src/server/permissions.ts` |
| 7 | Session and sign-in policy | `src/server/policy.ts`, `src/auth.config.ts` |
| 8 | Audit log | `src/server/audit.ts`, `src/models/AuditLog.ts`, `src/models/_shared.ts` |
| 9 | Auth.js and sign-in | `src/auth.config.ts`, `src/auth.ts`, `src/server/login.ts`, `src/types/next-auth.d.ts` |
| 10 | Per-request guard | `src/server/guard.ts`, `src/server/session.ts`, `src/server/page-auth.ts` |
| 11 | API wrapper | `src/server/api-route.ts`, `src/server/errors.ts`, `src/server/request.ts` |
| 12 | Proxy, CSP and headers | `src/proxy.ts`, `next.config.ts`, `src/app/layout.tsx` |
| 13 | First-admin setup | `src/server/setup.ts`, `src/app/api/setup/*` |
| 14 | Tests | `src/server/b1-security.server-test.ts`, `api-route.server-test.ts`, `infra.server-test.ts`, `src/validators/password.test.ts` |
| 15 | Differences from the B1 prompt | — |
| 16 | Known limits and what later phases add | — |
| 17 | Two-step sign-in (TOTP, recovery codes) | `src/server/totp.ts`, `src/server/mfa.ts`, `src/server/login.ts` |
| 18 | Store settings | `src/server/settings.ts`, `src/app/api/settings/*` |
| 19 | Breached passwords | `src/server/breached.ts` |
| 20 | Staff, invites and reset links | `src/server/users.ts`, `src/server/account.ts`, `src/server/email.ts` |
| 21 | Step-up, password change, devices | `src/server/account.ts`, `src/lib/user-agent.ts` |
| 22 | B2 tests | `src/server/b2-account.server-test.ts`, `totp.server-test.ts` |
| 23 | Differences from the B2 prompt | — |

---

## 1. Configuration
`env()` parses `process.env` with Zod once and caches it. Server code never reads `process.env` directly. The two exceptions are `src/proxy.ts` and `src/auth.config.ts`, which must stay free of `server-only` modules.

| Variable | Rule |
|---|---|
| `APP_URL` | Full URL, normalised to its origin. **https in production.** CSRF compares `Origin` with it. Auth.js builds its internal URLs from it |
| `AUTH_SECRET` | 32+ characters. Encrypts the session JWT |
| `DATA_ENCRYPTION_KEY` | Exactly 32 bytes, base64. Master key for AES-GCM and blind indexes (§3) |
| `HASH_PEPPER` | 32+ characters. Peppered hashes for IPs and rate-limit subjects |
| `SETUP_TOKEN` | Optional, 32+ characters. Unset means `/api/setup` is off |
| `TRUST_PROXY` | `true` only behind a proxy that **overwrites** `X-Forwarded-For` (Vercel does). Default `false` |
| `MONGODB_URI`, `MONGODB_DB`, `CRON_SECRET`, … | As in B0 |

- Required in production: `APP_URL`, `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `HASH_PEPPER`, `CRON_SECRET` (`PRODUCTION_REQUIRED`, which grows each phase).
- Errors name the variable and the problem, never the value.
- **At startup**, `src/instrumentation.ts` validates once and logs any problems. It skips mock-only builds, which have no backend variables.
- **On a request**, a bad environment fails closed with `503 SERVICE_UNAVAILABLE` (D-247).
- Generate every secret with `openssl rand -base64 32` (see `.env.example`).

## 2. Database
- One cached Mongoose connection per instance (survives hot reload), with `strictQuery`, `maxPoolSize: 10`, `w: 'majority'` and `retryWrites`.
- `autoIndex` is off in production. Run `npm run db:indexes` on deploy (`-- --dry-run` prints the diff first). This is the prompt's `sync-indexes` script; it runs with `tsx --conditions=react-server --env-file-if-exists=.env.local`.
- Models that hold secrets use `strict: 'throw'` (User, AuthSession, SystemFlag): an unknown field is an error, never silently dropped.

## 3. Crypto
| Function | Use |
|---|---|
| `randomToken(32)` | 32 random bytes, base64url: session ids, invite and reset tokens |
| `sha256(x)` | Fast hash for **high-entropy** secrets only (session ids, tokens) |
| `safeEqual(a, b)` | Constant time for any lengths: both sides are SHA-256'd to 32 bytes, then `timingSafeEqual` |
| `encrypt(plain, context)` / `decrypt(sealed, context)` | AES-256-GCM. Format `v1.<iv>.<tag>.<ciphertext>` (base64url). `context` (e.g. `user:<id>:mfa`) is bound as AAD, so a ciphertext copied to another field or record fails to decrypt |
| `blindIndex(value, context)` | HMAC-SHA256 for exact lookups on encrypted fields (B4: phone, email) |
| `pepperHash(x)` | HMAC with `HASH_PEPPER` for IPs, emails in rate-limit keys and audit `meta.emailKey` |

Encryption and blind indexing use **separate HKDF-SHA256 subkeys** of `DATA_ENCRYPTION_KEY` (`tbv/enc/v1`, `tbv/index/v1`). A future key rotation adds `v2` without touching `v1` data.

## 4. Passwords
- **Hashing (D-368):** bcrypt (`@node-rs/bcrypt`), cost 12 (OWASP minimum 10), stated explicitly. Input is NFKC-normalised, then pre-hashed: base64 of HMAC-SHA256 under the password pepper (44 ASCII characters), so bcrypt's 72-byte limit never truncates a password and no NUL byte reaches it. Stored as `p2:$2b$12$…` (no prefix when no pepper is set, development only). Argon2id hashes from before D-368 never verify.
- **`needsRehash(hash)`** reads the stored cost and pepper prefix. A good sign-in silently upgrades an old or weaker hash.
- **`burnPasswordCheck(pw)`** verifies against a throwaway hash, so an unknown, invite-only or locked account costs the same bcrypt work as a wrong password.
- **Policy** (`src/validators/password.ts`, owner's rule D-346, replacing D-256):
  - 12–128 characters (D-366; was 8);
  - at least one capital letter, one number and one special character (a space doesn't count);
  - must not contain the name part of the email (pieces of 4+ letters);
  - not in a known breach (Have I Been Pwned range check on the server, §19).

  Meeting every rule is "Strong"; 16+ characters is "Very strong". The same rules run in the browser (inline rules) and on the server (Zod), so they can't disagree. Sign-in never checks the format, so an older password still works.
- Kiosk exit PINs keep using `hashSecret`/`verifySecret` in `crypto.ts`.

## 5. Rate limiting
- Fixed windows in MongoDB (D-243): `RateLimit { _id: '<name>:<pepperHash(subject)>:<windowStart>', count, expiresAt }`.
- Each hit is one atomic `findOneAndUpdate` with `$inc` and upsert. When two first hits race to insert, the loser gets a duplicate-key error and retries once.
- A TTL index removes ended windows.
- Subjects (emails, IPs, ids) are always peppered hashes, so keys hold no personal data.
- `apiRoute({ rateLimit: { key: 'ip' | 'user' | 'device' | 'email', limit, windowSec } })` answers `429 RATE_LIMITED { retryAfterSec }` plus `Retry-After`.

## 6. Roles and permissions
- Two roles, `admin` and `staff`. Permissions are the contract's `resource:action` strings (permissions.md §1–§2). The prompt's 19-permission list maps onto them (§15).
- `can(principal, permission)` **denies by default**: an unknown principal or permission is false, including prototype names such as `constructor`.
- The matrix lives in `src/lib/auth/permissions.ts` with no server imports, so screens may use it to hide actions. Only the server's check counts.
- Admins hold everything. Staff hold the counter set: orders, bookings, customers, payments, wishlists, product reads.
- `GET /api/me` returns `{ id, name, email, role, permissions }`, with the role read from the database.

## 7. Session and sign-in policy (`src/server/policy.ts`)
| Rule | Value |
|---|---|
| Absolute session length | **8 h** (contract D-66/D-230; the prompt said 12 h, D-255). It is both the JWT `exp` and `AuthSession.expiresAt` |
| Idle timeout | **30 min** for Admin and Staff since the last real request (B8, ASVS 3.3.2, D-360; Staff had 60). The 30 s session poll does not count as activity |
| `lastSeenAt` writes | At most once a minute |
| Sign-in throttle | **5 attempts per email** (hashed) and **30 per IP** per 15 minutes. Every attempt counts; a successful sign-in clears that email's window |
| Lockout | **10 consecutive wrong passwords** lock the account for **30 minutes**. The counter resets when the lock starts and after a good sign-in |

The Admin TOTP requirement (D-231) is enforced on the API (`MFA_ENROLLMENT_REQUIRED`) and, since B2, on pages: `requirePageAuth` sends anyone `mfaRequired` without TOTP to `/account/security?enroll=1` (`ADMIN_MFA_PAGE_GATE = true`, D-257). Staff are `mfaRequired` when `security.requireStaffMfa` is on (D-277).

## 8. Audit log
- **Row:** `{ at, action, outcome: success | failure | denied, actorType, actorId, actorRole, entity, entityId?, before?, after?, reason?, ipHash?, userAgent?, requestId?, meta? }`.
  - `entity`/`entityId` are the prompt's `targetType`/`targetId`.
  - The raw IP is never stored, only `pepperHash(ip)`.
- **Writing:** `writeAudit(actor, entry, { session?, critical?, ip?, userAgent?, requestId? })`. In a handler, use `ctx.audit(entry, { session?, critical? })`, which adds the request's id, IP and user agent.
  - With a transaction `session`, or with `critical: true`, a failed write **fails the request**. Setup uses this.
  - Otherwise the write is best effort: logged, never blocking. Sign-in failures use this.
- **Scrubbing:** before it is stored, every key in `before`, `after` and `meta` is checked at any depth.
  - The personal-data keys from data-model §4 are redacted.
  - So is any key whose words read like a secret: password, token, pin, otp, mfa, cookie, authorization, credential, recovery, signature, salt, sid, or a compound like apiKey or privateKey.
  - Redacted values become `"[redacted]"`.
- **Append-only:** Mongoose hooks throw on every way to change or remove a row:
  - query `update*`, `replaceOne`, `delete*` and `findOneAnd*`, including the `findById*` forms;
  - document `save()` of an existing row, `doc.updateOne()` and `doc.deleteOne()`;
  - `bulkWrite` with anything but `insertOne`.

  Raw driver access bypasses Mongoose, so B8 gives the production database user no update or delete grant on `auditlogs` (and the other append-only collections).
- **B1 actions:**
  - `setup` (success or failure);
  - `user.login` (success, failure, or denied with a reason: `unknown_email`, `wrong_password`, `locked`, `status_<x>`, `email_rate_limited`, `ip_rate_limited`);
  - `user.login.locked`;
  - `session.revoke` (`signout`, `idle`);
  - `access.denied` (any 403 on a permission, with the permission, method and route).

## 9. Auth.js and sign-in
**Packages:** `next-auth@5.0.0-beta.32` and `@auth/core@0.41.3`, both pinned exactly (D-258).

**`src/auth.config.ts`** is the edge-safe half: no database, no `server-only`.
- JWT strategy, `maxAge` 8 h, sign-in page `/login`.
- Cookie `__Host-tbv.session` (`tbv.session` on plain-http dev): HttpOnly, SameSite=Lax, Path=/, Secure on https.
- The `jwt` callback keeps **only** `sub` (user id), `role` and `sid`: no name, email or picture in the cookie.
- The `session` callback exposes only `id` and `role`, never `sid`.

**`src/auth.ts`** is the server half.
- The Credentials provider calls `authorizeCredentials()`.
- `events.signOut` revokes the AuthSession and audits `session.revoke`.
- `POST /api/auth/login` and `POST /api/auth/signout` drive Auth.js core (`Auth(request, { raw, skipCSRFCheck })`) with an explicit Request, the same way next-auth's own server `signIn()` does. The difference is that they don't use `next/headers`. The routes stay normal `apiRoute` handlers (origin check, standard error envelope) and run in tests outside Next.
- Auth.js's own HTTP endpoints (`/api/auth/callback/*`, `/csrf`, `/providers`, `/signin`) are deliberately **not exposed**. The prompt's `[...nextauth]` catch-all is not created, so sign-in has exactly one door (D-258).

**`authorizeCredentials(raw, meta)`** (`src/server/login.ts`) runs these steps in order:
1. Zod-parse email and password. Malformed input is a plain failure.
2. Count one hit against the hashed email and against the IP. Over either limit: audit it, then throw `TooManyAttempts` (a `CredentialsSignin` with code `too_many_attempts`).
3. Find the user with `+passwordHash`. Unknown email, or an invite not yet accepted: run `burnPasswordCheck`, audit, return `null`.
4. Locked (`lockedUntil > now`): run `burnPasswordCheck`, audit, throw `too_many_attempts`.
5. Wrong password: atomically count the failure in one pipeline `findOneAndUpdate`. At 10 it sets `lockedUntil = now + 30 min` and resets the count. Audit (`user.login.locked` at the threshold), return `null`.
6. Account not `active` (invited or deactivated, right password): audit, return `null`. The response is the same generic failure.
7. Success:
   - reset the counters, record `lastLoginAt` and `lastLoginIpHash`, and re-hash if `needsRehash`;
   - create `AuthSession { tokenHash: sha256(sid), userId, sessionVersion, ipHash, userAgent, lastSeenAt, expiresAt }` with a random 32-byte `sid`;
   - clear the email's throttle window;
   - audit, and return `{ id, role, sid }` to Auth.js.

**The route maps the result:**
- `null` → `401 INVALID_CREDENTIALS` "That email and password don't match an active account." The response is the same for every cause.
- `too_many_attempts` → `429 RATE_LIMITED { retryAfterSec }` + `Retry-After`.
- Success → `{ session: { user: { id, name, email, role, mfaEnrolled }, expires } }` plus the cookie.

**Other routes:**
- `GET /api/auth/session` answers the same `Session` from the database, or `204` when signed out. It reads with `touch: false`, so polling doesn't count as activity.
- `POST /api/auth/signout` is public and same-origin only. It clears a stale cookie too (D-259).

## 10. Per-request guard (`src/server/guard.ts`)
`getAuthContext(req, { touch })` runs on **every** API call (it is apiRoute's session resolver, `session.ts`) and on every protected page load. Steps:
1. Decrypt the cookie on the server with `getToken`, passing the Cookie header only, so there is no Bearer fallback. `sid` never reaches the browser in clear.
2. Find the AuthSession by `sha256(sid)`. It must exist, not be revoked, not be expired, and belong to the token's user.
3. Load the user. They must exist and be `active`; else revoke (`user_inactive`).
4. `user.sessionVersion` must equal the session's; else revoke (`session_version`). Bumping it signs the user out everywhere.
5. Idle check by the role **from the database**. If it has passed, revoke (`idle`) and audit.
6. If `touch` and a minute has passed, update `lastSeenAt`.
7. Return `{ user: { id, name, email, role, mfa }, session: { id, expiresAt, idleExpiresAt }, ip, userAgent }`.

Deactivating a user, changing their role, bumping `sessionVersion` or revoking a session therefore takes effect on the **next request**. That is stronger than D-233's "within 60 s".

Callers:
- **`apiRoute({ auth: 'session' })`** → `401 UNAUTHENTICATED`, which the client turns into the session-expired modal (D-225).
- **`requirePageAuth(permission | permission[])`** (`src/server/page-auth.ts`) is called in the `(admin)` and `(pos)` layouts (`session:self`) and first thing in every protected page, with that page's permission (permissions.md §3). One database check per request is shared through React `cache()`. It redirects:
  - no session → `/login?next=…&reason=session-expired`;
  - missing permission → `/unauthorized?from=…`.
  
  It is inert in mock mode (D-246).
- **`requireAuth(req, permission?)`** is for server code outside apiRoute. It throws 401, or 403 with the denial audited.

## 11. API wrapper (`apiRoute`)
Order of steps:
1. Request id.
2. Maintenance.
3. **CSRF.**
4. Body: size, `application/json` only (else 415), safe parse.
5. Database.
6. Auth.
7. Admin MFA gate.
8. Permission (a 403 is audited).
9. Zod parse.
10. Rate limit.
11. Step-up.
12. Idempotency.
13. Handler.
14. Error mapping.

Every response carries `Cache-Control: no-store` and `x-request-id`.

- **CSRF (D-263):** every non-GET, except cron and Meta's webhook (both server to server: the cron secret and the HMAC signature prove the caller):
  - the browser's `Sec-Fetch-Site`, when sent, must be `same-origin`;
  - `Origin` must be present and equal `APP_URL`. Outside production, the origin the request arrived on is also accepted (for a LAN tablet in dev).
  - There is no Referer fallback.
  
  This sits on top of SameSite=Lax cookies.
- **Parsing:** JSON over 100 KB → 413. The contract's limit is stricter than the prompt's 1 MB. `JSON.parse` uses a reviver that drops `__proto__`, `constructor` and `prototype` keys. Zod strips unknown keys, and handlers copy validated fields one by one.
- **Errors:**
  - `ApiFailure` → its status;
  - `ZodError` → `400 VALIDATION_FAILED { issues }` (400, not 422: D-235, the UI handles 400);
  - Mongoose `ValidationError` and `CastError` → 400 with paths only;
  - duplicate key → `409 CONFLICT`;
  - database unreachable or bad env → 503;
  - anything else → `500 INTERNAL { requestId }`.
  
  Stack traces and driver messages are logged server-side only.
- **Client facts:** `getClientIp()` reads `X-Forwarded-For` (first entry, IP literal only) **only when `TRUST_PROXY=true`**. Otherwise every client reads as `unknown`, which is safe but coarse: per-IP limits become one bucket. `getUserAgent()` is trimmed to 300 characters.

## 12. Proxy, CSP and headers
**`src/proxy.ts` is not the security boundary.** It routes by the cookie alone:
- `/` → the role's home;
- `/admin` Admin only, except Staff on bookings and customers;
- `/pos` Admin or Staff;
- signed-in users are bounced off `/login`;
- `next` is kept as a relative path.

In live mode it decrypts the cookie with `getToken` but never touches the database. A revoked session still looks signed in to the proxy until the page's `requirePageAuth` runs.

**CSP:** a nonce per request, set on the request (Next stamps its scripts with it) and on the response:
```
default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic' ['unsafe-eval' in dev];
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: [https://res.cloudinary.com when Cloudinary is set];
font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';
upgrade-insecure-requests [production only]
```
- The root layout is `force-dynamic`, so no page is served as prerendered HTML without a nonce (D-260).
- B3 adds the upload origin to `connect-src` (`https://api.cloudinary.com` since D-378).

**`next.config.ts`:**
- `poweredByHeader: false`;
- `serverExternalPackages: ['@node-rs/bcrypt', …]`;
- on every response:
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`;
  - `X-Content-Type-Options: nosniff`;
  - `X-Frame-Options: DENY`;
  - `Referrer-Policy: strict-origin-when-cross-origin`;
  - `Cross-Origin-Opener-Policy: same-origin`;
  - `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()`.

## 13. First-admin setup
- **`GET /api/setup/status`** (public, 30/min per IP) → `{ needsSetup }`. It is true only while `SETUP_TOKEN` is set, the `bootstrap` flag is absent, and no Admin exists.
- **`POST /api/setup`** (public, **5 per hour per IP**):
  1. Not available → `404 SETUP_NOT_AVAILABLE`.
  2. Compare the token with `safeEqual`. A wrong token → `403 SETUP_TOKEN_INVALID`, audited.
  3. Hash the password.
  4. In one transaction: insert `SystemFlag { _id: 'bootstrap' }`, re-check that no Admin exists, create the active Admin, upsert `StoreSettings.storeName` (the rest of settings is B2's, D-261), and write the `setup` audit row (critical).
  
  Parallel requests collide on the flag's `_id`; exactly one commits and the rest get `SETUP_NOT_AVAILABLE`. Any failure, such as an email already taken (`DUPLICATE_EMAIL`), aborts the transaction and so **rolls the flag back**.
- The client then signs in through `/api/auth/login`.
- Unset `SETUP_TOKEN` once setup is done.

## 14. Tests
Run with `npm run test:server` (in-memory replica set, real Auth.js cookies) and `npm test`.

| Definition of done | Test (`src/server/b1-security.server-test.ts` unless noted) |
|---|---|
| Unknown email and wrong password: same response, similar timing | "unknown email and wrong password get the same response…" (bodies deep-equal; medians within 2×) + "invited or deactivated…" |
| 6th attempt in 15 min throttled | "the 6th attempt for one email…" (+ 30 per IP) |
| 10 wrong passwords lock the account | "10 consecutive wrong passwords lock…" (clock injected across windows; locked refuses the right password; unlocks after 30 min) + "a locked account answers 429 through the route" |
| Disabled user, bumped sessionVersion, revoked session, idle session rejected on the next request | "a disabled user…", "a bumped sessionVersion…", "sign-out revokes…", "a revoked session…", "an idle session is revoked…" |
| Staff 403 on an Admin permission, audited | "Staff get 403 on an Admin permission, and the denial is audited" |
| Cross-origin POST rejected | "a cross-origin POST is rejected…" (evil Origin, no Origin, `Sec-Fetch-Site: cross-site`) + "in production only APP_URL…"; `api-route.server-test.ts` origin tests |
| Audit log refuses updates and deletes | "refuses every update and delete path…" (11 paths) + scrubbing + no raw IPs |
| `/api/setup` succeeds exactly once in parallel | "succeeds exactly once, even with parallel requests" (5 at once) + wrong token, no token, rollback, 5/hour |

Also covered:
- the cookie holds only `sub`, `role` and `sid`, and only `sha256(sid)` is stored;
- the role from the database wins over the cookie's;
- the session poll doesn't touch `lastSeenAt`, and the throttle holds it to once a minute;
- hash upgrade, NFKC;
- `select: false` secrets and `strict: 'throw'`;
- the crypto format, AAD context, blind index and `safeEqual` (`infra.server-test.ts`);
- the policy rules and deny-by-default `can()` (`src/validators/password.test.ts`);
- forged `X-Forwarded-For` without `TRUST_PROXY` (`api-route.server-test.ts`).

## 15. Differences from the B1 prompt
The working rule: where the prompt and the frontend contract differ, the contract wins unless that weakens security (D-251, D-262).

| Prompt | Kept | Why |
|---|---|---|
| `src/lib/env.ts`, `src/lib/db.ts`, `src/lib/security/*`, `src/lib/api/route.ts`, `src/lib/audit.ts`, `src/lib/request.ts`, `src/lib/auth/{policy,guard}.ts` | `src/server/*` (same functions); permissions in `src/lib/auth/permissions.ts` as asked | CLAUDE.md and D-234 put server code in `src/server`; the lint rule keeps routes off the models |
| `apiRoute({ access: 'public' \| 'authenticated' \| Permission })` | `apiRoute({ permission, auth })` | Contract §1.1 (B0); device and cron auth kinds |
| 19 permissions (`inventory:read`, …) | The contract's matrix (permissions.md) | Screens and handlers already use it. Mapping: `inventory:*` → `products:*`/`categories:*`, `customers:pii:read` → `customers:read`/`customers:id_proof_view`, `bookings:create` → `orders:create`, `payments:record` → `orders:payment`, `payments:refund` → `orders:refund`, `discounts:apply`/`override` → staff cap/`orders:discount_any`, `staff:manage` → `users:manage`, `settings:manage` → `settings:write` |
| Session 12 h | 8 h | Contract D-66; shorter is stricter (D-255) |
| 422 for validation | 400 `VALIDATION_FAILED` | D-235, the UI's handling |
| 1 MB body limit | 100 KB | Contract; stricter |
| `status: disabled` | `deactivated` | Contract and screens |
| `Session` model | `AuthSession`, with the prompt's `tokenHash`, `sessionVersion`, `revokedReason` | Contract name; `_id` is the public handle for B2's session list |
| `lastLoginIp`, audit `ip` | `lastLoginIpHash`, `ipHash` | data-model §4: raw IPs are never stored |
| `invitedBy` | `createdBy` | Contract field |
| Audit `targetType`, `targetId` | `entity`, `entityId` | B0 model; same meaning |
| `src/app/api/auth/[...nextauth]/route.ts` exports the handlers | Not created; `POST /api/auth/login` and `/signout` drive Auth.js core | One sign-in door behind apiRoute; testable (D-258) |
| `/api/auth/signout` (contract: `session:self`) | Public | Clears stale cookies; origin-checked (D-259) |
| Setup 5 per hour (contract: 5 per 15 min) | 5 per hour | Stricter |
| Login 5 per email (contract: 5 failures → 5 min lock) | 5 attempts per email + 30 per IP per 15 min, plus a 10-failure / 30-min account lock | Stricter (D-264) |
| `Sec-Fetch-Site` must be same-origin | Must be same-origin **when sent** | Older Safari (kiosk tablets) omits it; `Origin` is always required (D-263) |
| `scripts/sync-indexes.ts` | `scripts/db-indexes.ts` (`npm run db:indexes`) | Already built in B0, same job |

## 16. Known limits and what later phases add
- **Lockout reveals that an account exists**, but only after 10 wrong passwords over 30+ minutes (the email throttle slows it), and the attempt locks the real user out, which is noisy. OWASP accepts this trade-off for lockouts.
- **Per-IP limits need `TRUST_PROXY=true` on Vercel.** Without it every client shares the `unknown` bucket: 30 sign-ins per 15 minutes for the whole store.
- **Background polling and idleness:** only `/api/auth/session` is exempt from "activity". Done in B6: the POS wishlist queue sends `X-TBV-Background: 1`, which the session resolver reads as `touch: false` (D-330).
- **The kiosk layout guard** (`requireDeviceOrAdmin`): done in B6. `/kiosk/pair` moved to `src/app/(kiosk-pair)` and the `(kiosk)` layout calls the guard (D-333). Device cookie, pairing and exit-PIN rules: D-324, D-328, D-331.
- **B2 (done, §17–§23).** Left for later: IP or city in the devices list (never: raw IPs aren't stored); a Settings field for `staffMaxDiscountPercent`, `earlyPickupDays`, `minAdvanceBp` (G-08 rest).
- **Settings cache:** each serverless instance caches settings for 30 s; another instance can serve the old values that long after a save. Checkout (B5) must read `getStoreSettings({ fresh: true })`.
- **Email in development:** without `RESEND_API_KEY` every send fails and is logged in `EmailLog` (`not_configured`); invite and admin reset links still show in the staff screen. A forgot-password link has no other way out in development (the token is never logged).
- **B8 (done, §25):** a database user without update or delete on append-only collections (`bv_app`); alerting on `authz.denied` and `auth.account_locked` spikes (monitoring.md).

---

## 17. First sign-in password change (replaces two-step sign-in, D-343)
- **No second factor.** TOTP, recovery codes, `/api/auth/mfa*`, `POST /api/users/[id]/mfa/reset` and Settings › Security are removed (D-231, D-257, D-275 superseded). Sign-in is email + password, one step; the lockout, throttles and new-device alert (§7–§9, D-340) are unchanged.
- **Who must change:** a user whose `passwordChangedAt` is empty, i.e. a password someone else set (the seed's `SEED_PASSWORD`). Setup, invite accept, reset links and password change all set `passwordChangedAt`, so a password the person chose is never questioned.
- **Gate:** the session answers `user.mustChangePassword: true`; `apiRoute` answers `403 PASSWORD_CHANGE_REQUIRED` except on `public` and `session:self` routes, and `requirePageAuth` redirects to `/account/security?first=1`, which shows only the password form. `POST /api/auth/password/change` sets `passwordChangedAt`; the same session is let through at once and is never asked again.
- Older documents may still hold an `mfa` sub-document; it is ignored, stripped from `toJSON`, and erased when the user is deleted.

## 18. Store settings
- One document `_id: 'store'`. Reads merge `SETTINGS_DEFAULTS` under whatever is stored (setup writes only the name, D-261/D-270). `getStoreSettings()` caches 30 s per instance; writes and version checks read fresh.
- `GET /api/settings/public` (public, `Cache-Control: public, max-age=60`): name, currency, digits, timezone, locale, terms version. `GET /api/settings/pos` (Staff and Admin): the register subset. `GET /api/settings` (Admin): everything, the exit PIN only as `exitPinSet`.
- `PATCH /api/settings` (`settings:write` **plus step-up**, D-273): sections + `version` (`409 STALE_VERSION { current }`, checked again in the conditional update). The server re-validates tax with currency and the three number prefixes on the merged result, refuses a currency change once an order exists (`CURRENCY_LOCKED`), refuses an invoice number at or below the last one issued this store-year (`INVOICE_NUMBER_TOO_LOW { min }`), bumps `terms.version` itself when the wording changes, hashes a new exit PIN with bcrypt, bounds `staffMaxDiscountPercent` 0–100 and the hour fields 1–168. One `settings.update` audit row per save with the changed sections before and after, in the same transaction; the PIN hash is redacted.

## 19. Breached passwords
Every new password (invite accept, reset, change, first-admin setup) is checked against Have I Been Pwned's range API with k-anonymity: SHA-1 of the NFKC password, only the first 5 hex characters are sent, `Add-Padding: true` hides the result size, the suffix is compared locally. A hit → `400 VALIDATION_FAILED` on the password field. Timeout 3 s; if the API is unreachable the check **fails open** and logs a warning. This sits on top of the local policy (§4).

## 20. Staff, invites and reset links
- **One link per user** (D-03): `token { hash: sha256(32 random bytes), purpose, expiresAt, usedAt }`. Only the hash is stored. Invites last `inviteExpiryHours` (72 h); resets **30 minutes** (D-272). Issuing a new link replaces the old one; deactivating a user or `DELETE /api/users/[id]/invite` removes it.
- **Check** `GET /api/invites/[token]?purpose=` (public, 30/15 min per IP): unknown or wrong purpose → `410 INVITE_INVALID`; used → `INVITE_USED`; expired → `INVITE_EXPIRED`. The email is **masked** (D-271).
- **Accept** `POST /api/invites/[token]/accept` (public, 10/15 min per IP) with `{ purpose, name?, password, confirm }`: one conditional update (unused, unexpired, purpose and status match) so it works exactly once under parallel requests. An invite activates the account (the client then signs in). A reset sets the password, clears the lock and the email throttle, bumps `sessionVersion` and revokes every session (every device signs out), and emails a `password-changed` notice. Both answer `{ email }`.
- **Forgot password** `POST /api/password-reset` (10/15 min per IP, 3/15 min per hashed email): always `202 { sent: true }`. Only an `active` account gets a link; finding it, issuing the link and sending run after the response.
- **Emails** carry only the link (built from `APP_URL`), never a password or code. Sent through Resend; every send is logged in `EmailLog` with the recipient hashed; a failure never fails the request.
- **Admin actions** (`users:manage`, all audited, critical):
  - `POST /api/users` invite (`DUPLICATE_EMAIL`); the link is returned once and emailed.
  - `PATCH /api/users/[id]`: role or status needs step-up; an Admin can't change their own (`SELF_CHANGE_NOT_ALLOWED`); invited → active is `INVALID_TRANSITION`. A change that could remove an active Admin writes a shared lock row (`Counter 'lock:admins'`) inside the transaction, so two Admins demoting each other at once conflict and one retries and gets `LAST_ADMIN`. Role or status changes bump `sessionVersion`.
  - `POST /api/users/[id]/invite` (resend invite or send reset; 20/h per admin), `DELETE …/invite`, `POST …/unlock` (clears the lock and email throttle), `POST …/sign-out` (bump + revoke all).

## 21. Step-up, password change, devices
- **Step-up** `POST /api/auth/step-up { password }` (5/15 min per user): wrong password → `401 INVALID_CREDENTIALS` (failures audited as `user.step_up`). Success stamps `AuthSession.stepUpAt` for **this device only**; routes marked `stepUp` accept it for **5 minutes** (D-273), else `401 STEP_UP_REQUIRED { methods }`. Guarded: refunds and void (B5), role/status changes, every settings save, and the B4/B6 items in permissions.md §4.
- **Password change** `POST /api/auth/password/change { currentPassword, password, confirm }` (5/15 min per user): current password checked (`400` on `currentPassword`), new one checked (§4, §19); in one transaction the hash changes, `sessionVersion` is bumped, **this** session is moved to the new version and every other session is revoked. A `password-changed` email follows.
- **Devices** `GET /api/me/sessions`: live sessions only (same `sessionVersion`, not revoked, expired or idle), `{ id, current, device: 'Chrome on macOS', createdAt, lastSeenAt }`; no IPs (D-278). `DELETE /api/me/sessions/[sid]` only for your own (anyone else's reads as `404`); `POST /api/me/sessions/revoke-others` keeps this one.

## 22. B2 tests
`npm run test:server` (`src/server/b2-account.server-test.ts`, real Auth.js cookies, in-memory replica set):

| Definition of done | Test |
|---|---|
| Permission matrix: 401 signed out, 403 wrong role, success for the right role, every B2 endpoint | "401 signed out, 403 for the wrong role (and for an Admin without MFA), success for the right role" (26 endpoints; also `MFA_ENROLLMENT_REQUIRED` for an un-enrolled Admin; every 403 audited) |
| Invite, reset and recovery tokens single use and expiring | "…the link works exactly once" (3 parallel accepts → one wins), "an expired invite…", "a reset link lasts 30 minutes, works once…", "an expired reset link…", "a recovery code signs in once and never again…" |
| A replayed TOTP code is rejected | "…refuses a replayed one" (same code, and an older step), "two requests with the same code at once: exactly one signs in" |

Also: enrolment stores only ciphertext and hashes; wrong codes lock like wrong passwords; Staff MFA requirement; step-up per device and its 5-minute expiry; self-change and the parallel last-admin race; sign-out on role change; unlock and sign-out everywhere; directory fields; settings defaults, version, PIN hashing, terms version, audit before/after, currency lock, tax rule, bounds; password change keeps this device only; devices list ownership; breached password refused with only the prefix sent, and fails open. `totp.server-test.ts`: RFC 6238 vectors, base32, window and replay.

## 23. Differences from the B2 prompt
| Prompt | Kept | Why |
|---|---|---|
| `Invite` and `PasswordReset` collections (TTL) | `User.token` (one live link per user, D-03) with `usedAt` kept | Contract and screens (invited people are users); expiry checked on every use, so a TTL adds nothing |
| `POST /api/staff/invites`, `…/resend`, `DELETE …` | `POST /api/users`, `POST/DELETE /api/users/[id]/invite` | Contract paths (D-269) |
| `POST /api/invites/accept { token, … }` | `POST /api/invites/[token]/accept { purpose, … }` (also does resets) | Contract |
| `POST /api/auth/password/forgot`, `/reset` | `POST /api/password-reset`, `POST /api/invites/[token]/accept` (purpose reset) | Contract |
| `POST /api/auth/password/change` | Added as is | Not in the contract |
| `/api/auth/mfa/setup`, `/verify`, `/disable` | `/api/auth/mfa/enroll`, `/enroll/verify`, `DELETE /api/auth/mfa` (+ `GET /api/auth/mfa`, `/recovery-codes`) | Contract |
| `GET /api/auth/sessions`, `DELETE …/:id`, `POST …/revoke-all` | `GET /api/me/sessions`, `DELETE /api/me/sessions/[sid]`, `POST /api/me/sessions/revoke-others` | Contract |
| `POST /api/auth/reauth`, `Session.reauthAt`, `requireRecentAuth(5 min)` | `POST /api/auth/step-up`, `AuthSession.stepUpAt`, apiRoute `stepUp` with **5 min** | Contract names; the prompt's 5 min is stricter than the contract's 10 (D-273) |
| `GET/PATCH /api/staff`, `/:id/unlock`, `/:id/sign-out` | `/api/users`, `/api/users/[id]`, `/api/users/[id]/unlock`, `/sign-out` | Contract paths; unlock and sign-out added |
| `staff:manage`, `settings:manage` | `users:manage`, `settings:write` | Contract vocabulary (security.md §15) |
| `GET /api/settings` for any signed-in user, public fields for Staff | Admin only; Staff use `/api/settings/pos` | Contract #17; Staff get less |
| Settings change step-up | Every `PATCH /api/settings` | Prompt (stricter than the contract) |
| StoreSettings field names (`taxRateBp`, `lateFeePerDay`, `invoicePrefix`, `rentalTerms`…) | The contract's `storeSettingsSchema` shape (`tax.rates[]`, `rental.lateFee`, `invoice.prefix`, `terms.text`…), plus `updatedBy` | Screens use it |
| Reset link 30 min | 30 min | Contract said 1 h; stricter (D-272) |
| Masked email on the token check | Masked | Contract showed it in full; stricter (D-271) |
| Recovery codes sha256 | HMAC-SHA256 with `HASH_PEPPER`, 10-character codes | Stronger against offline guessing (D-275) |
| Devices list shows IP | No IP | Raw IPs are never stored (D-278) |
| Puppeteer (stack line) | `@react-pdf/renderer` | D-239 (owner) |

## 24. Customers' personal data (B4)
- **At rest:** phone, email, address and ID-proof storage keys are AES-256-GCM (`v1.…`, HKDF `enc` subkey) bound to `customer:<id>:<field>`; lookups use HMAC blind indexes (HKDF `index` subkey). No plaintext copy or plaintext key (the old `phoneKey`) remains; `npm run db:encrypt-customers` migrates older data (D-291, D-296).
- **In responses:** masked by default. Full values only from `GET /api/customers/[id]/contact` (`customers:read_pii`); ID-proof links need `customers:id_proof_view` + `customers:read_pii`. Both write a critical audit row first, so a view without a record is impossible, and both are rate-limited (D-293).
- **Files:** ID proofs land in the private bucket via presigned POST (pinned type and size); finalising re-encodes images (EXIF/GPS gone) and refuses PDFs with active content; links are 5-minute presigned GETs on the storage origin, never the app's (D-292).
- **Erasure and merge:** Admin + step-up; erasure keeps the financial records until `retainUntil` (D-295); merge re-seals moved ID proofs for the survivor (D-297).
- **Logs:** handlers never log values; a ciphertext that won't open logs the customer id and field only. Phone and email searches go in the body of `POST /api/customers/search`; `GET /api/customers` refuses them, so they never sit in a URL or a platform access log (B8, D-359).

## 25. Release hardening (B8)
B8 adds no endpoint except `POST /api/customers/search`. Its write-ups:
- **ASVS 4.0.3 Level 2 review:** [asvs-review.md](asvs-review.md). 258 requirements; every fail fixed except 3 owner decisions and 3 go-live steps.
- **Generated permission matrix:** [route-matrix.md](route-matrix.md), checked by `b8-matrix.server-test.ts`.
- **Logs, alerts and the health check:** [monitoring.md](monitoring.md).
- **Atlas setup, database users, backups and the restore drill:** [database-hardening.md](database-hardening.md).
- **Rotating every secret:** [key-rotation.md](key-rotation.md).
- **Incident procedures:** [runbooks.md](runbooks.md).

Rules added (decisions D-347–D-365):
- **Passwords:**
  - pepper from `HASH_PEPPER` (`p1:` argon2 hashes, upgraded at sign-in); since D-368 the HMAC key of the bcrypt pre-hash (`p2:` hashes);
  - a breached password found at sign-in must be changed before anything else.
- **Sessions:** idle 30 minutes for everyone.
- **Step-up:** also to invite an Admin or issue someone's reset link. A route that always needs one checks it before parsing the request.
- **Database:**
  - production needs TLS in `MONGODB_URI` and always signs in with SCRAM-SHA-256 (D-379);
  - it refuses a privileged or unauthenticated database user;
  - it never builds indexes or creates collections.
- **Encryption keys:** versioned `DATA_ENCRYPTION_KEY` with `_VERSION` and `_PREVIOUS`, and the resumable `npm run db:rotate-data-key`.
- **Logs:**
  - routes logged as declared (tokens in paths were being logged before);
  - every line scrubbed of emails, numbers and tokens;
  - `x-vercel-id` trusted only with a safe shape;
  - no `console` in server code (lint).
- **API answers:** `Content-Disposition: attachment; filename="api.json"` on every JSON answer.
- **Dev routes:** 404 on a Vercel production deployment.

## 26. Customer WhatsApp (docs/whatsapp)

- **Webhook auth (`apiRoute` auth `webhook`):**
  - `POST /api/webhooks/whatsapp` reads the raw body and checks `X-Hub-Signature-256`: HMAC-SHA256 with `WHATSAPP_APP_SECRET`, compared in constant time.
  - The check runs before the body is parsed, so a forged body is never parsed or acted on.
  - A missing or wrong signature gets `401` and logs `webhook.invalid_signature`.
  - The caller is a `webhook` principal that holds only `webhooks:whatsapp`, and the route skips the Origin check.
  - `GET` (Meta's subscription handshake) answers the challenge only when `hub.verify_token` equals `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (constant time), else `403`. It is rate-limited per IP.
  - Meta redelivers for up to 7 days, so handling is idempotent: unique message ids, statuses that only move forward.
- **Consent:**
  - Only customers who opted in are messaged. Consent records when, how (POS, admin, kiosk) and by whom, and is audited (`customer.whatsapp.opt_in` / `opt_out`) with the number's last four digits only.
  - A reply that is an opt-out word opts the customer out at once and cancels their queued messages.
  - Erasing a customer drops their consent, cancels their queued messages and deletes their replies.
- **Personal data:**
  - The number is decrypted only in the worker, for the one send.
  - The outbox stores `phoneLast4`, never the number.
  - A different WhatsApp number is a sealed field (`customer:<id>:whatsapp_phone`) with its own blind index.
  - Replies are sealed per customer and message (`customer:<id>:reply:<waMessageId>`) and kept 365 days (TTL).
  - Key rotation covers both.
  - Logs carry `toLast4` at most; provider errors are scrubbed (`scrubText`). The access token is only ever an `Authorization` header and is never logged.
- **No real customers outside production:** with the Meta provider, any deployment that isn't Vercel production (`VERCEL_ENV`) sends only to `WHATSAPP_TEST_ALLOWLIST`. The console provider sends nothing.
- **PDFs go by media upload, never a public link.** Meta keeps uploaded media for 30 days. If links are ever used instead, they must be the signed `/api/documents/[token]` with a short life.
