# OWASP ASVS Level 2 review (B8)

**Scope:** the backend and what it serves: route handlers, auth, data layer, files, emails and PDFs, the kiosk API, config and CI, as of 2026-11-19 (B8). The browser UI is in scope where a requirement is about what the server sends (headers, cookies, storage).

**Standard:** OWASP ASVS **4.0.3**, every Level 1 and Level 2 requirement (L2 includes L1). Version 5.0 renumbered the standard; mapping this review to it is future work (D-354).

**Method:** each requirement checked against the code and its tests. Evidence names the file, the test, or the doc that proves it.

**Results:**

| Result | Meaning |
|---|---|
| **Pass** | Met, with evidence |
| **Fixed** | Failed at the start of B8; fixed and tested in B8 |
| **N/A** | The feature doesn't exist here (e.g. no SOAP, no OTP), with the reason |
| **Owner** | Fails because of an explicit owner decision; the fix is ready, and the owner chooses |
| **Go-live** | Met by a configuration step that can only be done on the production accounts (Atlas, Vercel, Cloudinary), listed with the step |

## Summary

| Result | Count |
|---|---|
| Pass | 186 |
| Fixed in B8 | 24 |
| N/A | 42 |
| Owner decision | 3 |
| Go-live configuration | 3 |
| **Total** (every L1 and L2 requirement in 4.0.3) | **258** |

**Fixed in B8:** 1.6.3, 1.7.1, 1.7.2, 1.9.1, 1.14.3, 2.1.1, 2.1.7, 2.4.5, 3.3.2, 4.3.3, 6.2.4, 7.1.1, 7.1.3, 7.3.1, 7.3.3, 8.1.4, 8.3.1, 9.2.2, 11.1.7, 11.1.8, 13.1.3, 14.2.5, 14.4.2, 14.5.4.

Every Fail found was fixed in B8, except the 3 owner decisions and the 3 go-live configuration steps below.

### Open: owner decisions

These three contradict a decision the owner made; nothing was changed without them. Each has a ready fix.

| # | Requirement | Why it fails | Fix (small unless noted) |
|---|---|---|---|
| 2.1.9 | No composition rules | D-346 requires a capital, a number and a special character | Drop those three rules from `PASSWORD_RULES`; the breach check and the email-name rule stay. The owner kept them (D-366) |
| 4.3.1 | MFA on administrative interfaces | D-343 removed two-step sign-in today | Re-introduce TOTP for Admins (the B2 implementation: RFC 6238, replay-safe, recovery codes) as required for Admin, optional for Staff. Medium: model field, 3 routes, login step, enrolment screen |
| 6.4.2 | Key material not exposed to the app (isolated security module) | `DATA_ENCRYPTION_KEY` is held by the app, in memory | AWS KMS envelope encryption: KMS keeps the master key, the app gets data keys. Architecture change (latency, AWS dependency); for a single-store app the current design (env secret, rotation, separate backup) is a reasonable accepted risk. The owner decides |

### Open: go-live configuration

| # | Requirement | Step |
|---|---|---|
| 1.9.2 / 9.2.x Atlas side | Network path to the database | database-hardening.md §2: private endpoint/peering or fixed egress IPs, never `0.0.0.0/0` (code side Fixed: TLS + SCRAM-SHA-256 enforced) |
| 10.3.3 | No subdomain takeover | Before launch: list every DNS record for the domain (app, CDN for product photos, Resend's DKIM/SPF/DMARC records, email.md §3); remove any CNAME to a service no longer in use. Re-check when a service is dropped |
| 12.4.2 | Uploaded files scanned for malware | Product photos are fully re-encoded (sharp → WebP), so no uploaded byte is ever served. **ID proofs keep PDFs as uploaded** (scripts and attachments refused, private `authenticated` storage, 5-minute links). Since the move to Cloudinary (D-378) there is no GuardDuty scan: turn on a Cloudinary malware-detection add-on for `id-proofs/` if the plan offers one, otherwise the owner accepts the risk |

---

## V1 Architecture, design and threat modelling

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 1.1.1 | 2 | Secure development lifecycle | Pass | Phases B0–B8, each with security rules and a definition-of-done test suite (`docs/PROGRESS.md`); CI gates (V14) |
| 1.1.2 | 2 | Threat modelling for design changes | Pass | Per phase: `security.md` (B1, B2, B4 §24), `booking-state-machine.md` §6 edge cases, the B-prompts' attack lists turned into tests (b1–b8 suites). No separate STRIDE document |
| 1.1.3 | 2 | User stories carry security constraints | Pass | `docs/backend/api-contract.md` §3: permissions, step-up, idempotency, rate limits per endpoint |
| 1.1.4 | 2 | Trust boundaries, components and data flows documented | Pass | `security.md` §1–§12 (browser → proxy → `apiRoute` → DB/Cloudinary/Resend), `api-contract.md` §1.3 server-only boundary, §1.4 uploads |
| 1.1.5 | 2 | High-level architecture and remote services analysed | Pass | `docs/backend/` (Vercel, Atlas, Cloudinary, Resend, WhatsApp, HIBP), D-228–D-243 |
| 1.1.6 | 2 | Centralised, simple, vetted security controls | Pass | One wrapper for every route (`apiRoute`: origin, size, auth, permission, step-up, parse, rate limit, idempotency, errors), proven over all 104 handlers (`b8-matrix.server-test.ts`) |
| 1.1.7 | 2 | Secure coding guidance available | Pass | `CLAUDE.md` hard rules, `security.md`, `api-contract.md` §1, lint rules (no models in client code, no console on the server, no raw writes to append-only collections) |
| 1.2.1 | 2 | Components run with unique, least-privilege accounts | Pass | Serverless functions (no OS accounts). Database users `bv_app` / `bv_migrate` / `bv_reports` (database-hardening.md §3, b8-database test); Cloudinary through its own API key pair per environment |
| 1.2.2 | 2 | Communications between components authenticated | Pass | App→Atlas SCRAM-SHA-256, App→Cloudinary signed API key, App→Resend/WhatsApp API tokens, Vercel Cron→app bearer `CRON_SECRET` (constant-time compare) |
| 1.2.3 | 2 | One vetted authentication mechanism | Pass | Auth.js v5 credentials behind one door, `POST /api/auth/login` (D-258); kiosks by device token only (B6) |
| 1.2.4 | 2 | All authentication pathways equally strong | Pass | Setup, invite accept, reset and change all use the same policy, hashing and throttles (`security.md` §4, §20) |
| 1.4.1 | 2 | Trusted enforcement points | Pass | Server only: `apiRoute` + `requirePageAuth`; the UI's `RoleGate` is cosmetic (`security.md` §6) |
| 1.4.4 | 2 | One vetted access control mechanism | Pass | `can(principal, permission)` deny-by-default matrix (`src/lib/auth/permissions.ts`), used by every route and page |
| 1.4.5 | 2 | Feature/attribute-based access control | Pass | `resource:action` permissions, not role checks in handlers (`permissions.md` §1–§2) |
| 1.5.1 | 2 | Input and output requirements defined | Pass | Zod validators per endpoint (`src/validators`), DTOs (`src/services/types.ts`) |
| 1.5.2 | 2 | No serialization with untrusted clients | Pass | JSON only, prototype keys dropped while parsing (`api-route.ts` `safeJsonParse`) |
| 1.5.3 | 2 | Validation on the trusted service layer | Pass | Every route's body/query/params parsed by `apiRoute` before the handler |
| 1.5.4 | 2 | Output encoding near the interpreter | Pass | React escaping; email templates' `esc()` (`src/lib/email/layout.ts`); PDFs drawn as text nodes |
| 1.6.1 | 2 | Key management policy | Pass | `key-rotation.md`, database-hardening.md §7 |
| 1.6.2 | 2 | Key material protected by its consumers | Pass | Keys only in Vercel sensitive env vars; HKDF subkeys per purpose and version (`crypto.ts`); never logged (env errors name variables, not values) |
| 1.6.3 | 2 | Keys and passwords replaceable; re-encryption process | Fixed | Versioned `DATA_ENCRYPTION_KEY` + resumable `npm run db:rotate-data-key` (D-353, b8-security "rotation"); every secret's rotation in `key-rotation.md` |
| 1.6.4 | 2 | Client-side secrets treated as insecure | Pass | No secret ships to the browser (`NEXT_PUBLIC_*` are switches only); kiosk exit PIN checked on the server (B6) |
| 1.7.1 | 2 | Common logging format | Fixed | `src/server/log.ts`: one JSON shape, event names, request ids (monitoring.md §1); lint forbids `console` on the server |
| 1.7.2 | 2 | Logs sent to a remote system | Fixed | Vercel Log Drain to the alerting tool (monitoring.md §5, go-live step 1) |
| 1.8.1 | 2 | Sensitive data identified and classified | Pass | `data-model.md` §4 (personal, secret, financial), `REDACTED_KEYS` (`audit.ts`) |
| 1.8.2 | 2 | Protection requirements per level | Pass | Personal: AES-GCM + masked responses + audited reveal (B4); secrets: hashed (bcrypt / sha256 / HMAC); financial: append-only + validators (B5) |
| 1.9.1 | 2 | Communications between components encrypted | Fixed | HTTPS to every service; production refuses a MongoDB URI without TLS (`mongoUriProblems`, b8-security) |
| 1.9.2 | 2 | Both sides' authenticity verified | Go-live | Certificate checks can't be turned off (`tlsAllowInvalid*` refused); the network path is the Atlas step above |
| 1.10.1 | 2 | Source control with reviewed changes | Pass | Git + GitHub; CI on every PR (`.github/workflows/ci.yml`). Protect `main` (required PR + green CI) at go-live |
| 1.11.1 | 2 | Components defined by business/security function | Pass | `docs/backend/frontend-inventory.md`, `src/server/*` one module per domain |
| 1.11.2 | 2 | High-value flows don't share unsynchronised state | Pass | Checkout locks products (`availabilityRev`) inside one transaction; later actions lock the order (`ledgerRev`, `opKeys`); 50-way race test (b5) |
| 1.12.2 | 2 | Uploads served as downloads or from another domain | Pass | Product photos from Cloudinary's CDN (`res.cloudinary.com`); private files through short-lived signed Cloudinary download links, never the app's origin |
| 1.14.1 | 2 | Components of differing trust segregated | Pass | Kiosk (device token, public fields only, B6) vs POS/Admin (sessions); public and private buckets; three database users |
| 1.14.2 | 2 | Signed binaries, trusted deployment | Pass | `npm ci` from the lockfile + `npm audit signatures` in CI; Vercel builds from the Git commit |
| 1.14.3 | 2 | Pipeline warns of outdated or insecure components | Fixed | CI `security` job: `npm audit --audit-level=high` fails the build (B8) |
| 1.14.4 | 2 | Pipeline builds and verifies the deployment automatically | Pass | CI: typecheck, lint, unit, server tests, build; Vercel deploys the same commit |
| 1.14.5 | 2 | Deployments sandboxed / isolated | Pass | Vercel functions (isolated per invocation); Atlas reached only through the configured network path |
| 1.14.6 | 2 | No unsupported client technologies | Pass | No Flash, ActiveX, Silverlight, Java applets or NaCl |

## V2 Authentication

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 2.1.1 | 1 | Passwords ≥ 12 characters | Fixed | `PASSWORD_MIN = 12`, shared by the UI and the server (owner, D-366; was 8). Existing passwords keep working: sign-in doesn't check the format |
| 2.1.2 | 1 | ≥ 64 allowed, ≤ 128 refused | Pass | `PASSWORD_MAX = 128` |
| 2.1.3 | 1 | No truncation | Pass | The NFKC-normalised password is pre-hashed (HMAC-SHA256 → 44 base64 characters) before bcrypt, so the 72-byte limit never truncates it (D-368, b1 "no bcrypt truncation") |
| 2.1.4 | 1 | Any printable Unicode, incl. spaces and emoji | Pass | No character filtering; NFKC (`password.ts`) |
| 2.1.5 | 1 | Users can change their password | Pass | `/account/security`, `POST /api/auth/password/change` |
| 2.1.6 | 1 | Change needs current and new password | Pass | `changePasswordSchema` (current, new, confirm) |
| 2.1.7 | 1 | Breached-password check at registration, login and change | Fixed | Setting a password: HIBP k-anonymity (B2). **Sign-in (B8):** a breached password must be changed before anything else (`passwordBreachedAt`, D-361, b8-security) |
| 2.1.8 | 1 | Strength meter | Pass | `PasswordStrength` component + shared `passwordStrength()` |
| 2.1.9 | 1 | No composition rules | **Owner** | D-346. See "Open" |
| 2.1.10 | 1 | No periodic rotation or history | Pass | None |
| 2.1.11 | 1 | Paste, password managers, external auth allowed | Pass | No paste blocking; `autocomplete="current-password"`/`"new-password"` |
| 2.1.12 | 1 | Show the password temporarily | Pass | `PasswordInput` show/hide |
| 2.2.1 | 1 | Anti-automation (credential stuffing, brute force) | Pass | 5/email + 30/IP per 15 min, 10-failure 30-min lock (B1, D-264); throttles on every token/code endpoint |
| 2.2.2 | 1 | Weak authenticators (SMS, email) only secondary | Pass | Email carries only recovery links (2.5), never a sign-in factor |
| 2.2.3 | 1 | Secure notifications after auth changes | Pass | `password-changed` email (B2), `new-sign-in` alert (D-340) |
| 2.3.1 | 1 | System-generated initial passwords/codes random and expiring | Pass | Invite tokens 256-bit, 72 h, single use; setup token 32+ chars; seed passwords forced to change (D-343) |
| 2.3.2 | 2 | Hardware authenticators supported | N/A | No second factor (D-343); see 4.3.1 |
| 2.3.3 | 2 | Renewal instructions for time-bound authenticators | N/A | None |
| 2.4.1 | 2 | Passwords stored with an approved KDF | Pass | bcrypt (D-368) |
| 2.4.2 | 2 | Salt ≥ 32 bits, unique | Pass | bcrypt's 128-bit random salt per hash |
| 2.4.3 | 2 | PBKDF2 iterations | N/A | bcrypt, not PBKDF2 |
| 2.4.4 | 2 | bcrypt work factor | Pass | Cost 12 (≥ 10), stated in `BCRYPT_COST`; lower-cost hashes upgraded at sign-in (D-368) |
| 2.4.5 | 2 | Extra KDF iteration with a secret salt | Fixed | Pepper (HKDF of `HASH_PEPPER`) as the HMAC key of the bcrypt pre-hash; `p2:` hashes; unpeppered hashes upgraded at sign-in (D-358, D-368, b8-security) |
| 2.5.1 | 1 | Activation/recovery secret not sent in clear text | Pass | Single-use link tokens, only their hash stored; never passwords |
| 2.5.2 | 1 | No hints or security questions | Pass | None |
| 2.5.3 | 1 | Recovery doesn't reveal the password | Pass | Reset sets a new one |
| 2.5.4 | 1 | No shared or default accounts | Pass | Seed refuses production; seeded passwords must be changed at first sign-in (D-343) |
| 2.5.5 | 1 | Notify when an auth factor changes | Pass | `password-changed` email |
| 2.5.6 | 1 | Secure recovery (time-limited, single use) | Pass | Reset links 30 min, single use, masked email check; same 202 answer either way (B2) |
| 2.5.7 | 2 | Lost OTP/MFA: identity proofing | N/A | No MFA (D-343) |
| 2.6.1–2.6.3 | 2 | Look-up secrets (recovery codes) | N/A | Removed with MFA (D-343) |
| 2.7.1–2.7.6 | 1–2 | Out-of-band verifiers (SMS, push, email codes) | N/A | None used for authentication |
| 2.8.1–2.8.6 | 1–2 | One-time passwords | N/A | None (D-343) |
| 2.9.1–2.9.3 | 2 | Cryptographic authenticators | N/A | None |
| 2.10.1 | 2 | Service secrets aren't unchanging privileged credentials | Pass | `bv_app` holds no privileged role (refused at start if it does); every secret rotatable (`key-rotation.md`); the Cloudinary key pair rotates (key-rotation.md) |
| 2.10.2 | 2 | No default service credentials | Pass | All generated (`openssl rand`), validated length (`env.ts`) |
| 2.10.3 | 2 | Service passwords protected | Pass | Vercel sensitive env vars; password manager (database-hardening.md §7) |
| 2.10.4 | 2 | No secrets in source code | Pass | `.env*.local` ignored; `.env.example` empty values; gitleaks over the whole history in CI (B8) |

(The 2.6–2.9 rows each stand for every requirement in that section: 3 + 6 + 6 + 3 = 18 requirements, all N/A.)

## V3 Session management

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 3.1.1 | 1 | No session tokens in URLs | Pass | Cookie only |
| 3.2.1 | 1 | New token at sign-in | Pass | New 256-bit `sid` per sign-in (`login.ts`) |
| 3.2.2 | 1 | ≥ 64 bits of entropy | Pass | 256 |
| 3.2.3 | 1 | Stored in secure cookies | Pass | `__Host-tbv.session`, HttpOnly, Secure, SameSite=Lax |
| 3.2.4 | 2 | Approved cryptography for tokens | Pass | `crypto.randomBytes`; Auth.js JWE (A256CBC-HS512) |
| 3.3.1 | 1 | Sign-out invalidates the session | Pass | Revokes the `AuthSession` row; every request re-checks it (D-265) |
| 3.3.2 | 2 | Re-auth every 12 h or after 30 min idle | Fixed | 8 h absolute; idle **30 min for everyone** (Staff was 60, D-360; b1 test updated) |
| 3.3.3 | 2 | Option to end other sessions after a password change | Pass | A change bumps `sessionVersion` (all other sessions end) |
| 3.3.4 | 2 | Users can see and end their sessions | Pass | `/account/security` devices, `/api/me/sessions*` |
| 3.4.1 | 1 | Secure attribute | Pass | `auth.config.ts` |
| 3.4.2 | 1 | HttpOnly | Pass | `auth.config.ts`; kiosk `tbv_device` too |
| 3.4.3 | 1 | SameSite | Pass | Lax (session), Strict (device) |
| 3.4.4 | 1 | `__Host-` prefix | Pass | `__Host-tbv.session` |
| 3.4.5 | 1 | Path attribute set | Pass | `/` (session), `/kiosk` + `/api/kiosk` (device) |
| 3.5.1 | 2 | OAuth refresh tokens revocable | N/A | No OAuth |
| 3.5.2 | 2 | Session tokens, not static API secrets, for users | Pass | — |
| 3.5.3 | 2 | Stateless tokens signed/encrypted and checked | Pass | JWE + database check of row, user status, `sessionVersion`, idleness on every request |
| 3.7.1 | 1 | Re-auth before sensitive actions | Pass | 5-minute password step-up (D-273) on refunds, voids, deletes, settings, devices, role/status changes; **B8:** also inviting an Admin and issuing a reset link (D-357) |

(3.6.x is L3 only.)

## V4 Access control

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 4.1.1 | 1 | Enforced on a trusted service layer | Pass | `apiRoute` / `requirePageAuth` |
| 4.1.2 | 1 | Access attributes can't be changed by users | Pass | Role read from the database per request; bodies never carry role or price authority |
| 4.1.3 | 1 | Least privilege | Pass | Staff counter set only (`permissions.md` §2); generated matrix over every route × caller (`b8-matrix`, `route-matrix.md`) |
| 4.1.5 | 1 | Fails securely | Pass | Deny by default (`can()`); an exception answers 500 with no detail |
| 4.2.1 | 1 | Protected against IDOR | Pass | Single store: Staff see all customers by role. Own-only resources checked (sessions, uploads by owner (b3), ID proofs per customer, documents by signed token) |
| 4.2.2 | 1 | Strong CSRF protection | Pass | `Origin` = `APP_URL` + `Sec-Fetch-Site` on every unsafe method (D-263), SameSite cookies (b1 tests) |
| 4.3.1 | 1 | MFA for admin interfaces | **Owner** | D-343. See "Open" |
| 4.3.2 | 1 | No directory listing or metadata files | Pass | Vercel serves the build output only; `/dev/*` pages 404 in production |
| 4.3.3 | 2 | Extra authorisation for high-value actions | Fixed | Step-up list above (3.7.1); B8 closed the gap where inviting an Admin or minting a reset link needed none (D-357) |

## V5 Validation, sanitisation and encoding

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 5.1.1 | 1 | HTTP parameter pollution | Pass | Repeated query keys become arrays and fail the string schemas |
| 5.1.2 | 1 | Mass assignment | Pass | Handlers pick validated fields explicitly; `strict: 'throw'` on secret-holding models |
| 5.1.3 | 1 | Allow-list validation | Pass | Zod on every input (enums, regexes, bounds) |
| 5.1.4 | 1 | Structured data strongly typed | Pass | Zod + Mongoose `strictQuery`; `$jsonSchema` validators on bookings/payments (B5) |
| 5.1.5 | 1 | Redirects only to allowed destinations | Pass | `next` must be a same-site relative path (`src/lib/auth/redirect.ts`) |
| 5.2.1 | 1 | Untrusted HTML sanitised | N/A | No rich-text input |
| 5.2.2 | 1 | Unstructured data sanitised | Pass | Notes and names are plain text, React-escaped |
| 5.2.3 | 1 | SMTP/IMAP injection | Pass | Resend API with validated addresses; subjects from templates |
| 5.2.4 | 1 | No eval or dynamic code | Pass | None in `src` (Semgrep in CI) |
| 5.2.5 | 1 | Template injection | Pass | No user-supplied templates |
| 5.2.6 | 1 | SSRF | Pass | Outbound calls go to fixed hosts only; product photo URLs from other hosts refused (B3) |
| 5.2.7 | 1 | SVG scriptable content | Pass | Uploads accept JPEG/PNG/WebP (re-encoded) and PDF; no SVG |
| 5.2.8 | 1 | Markdown / BBCode scriptable content | N/A | None |
| 5.3.1 | 1 | Context-aware output encoding | Pass | React; `esc()` in emails, incl. attributes |
| 5.3.2 | 1 | User's character set preserved | Pass | UTF-8 throughout |
| 5.3.3 | 1 | XSS-safe escaping | Pass | No `dangerouslySetInnerHTML`; nonce CSP with `strict-dynamic` |
| 5.3.4 | 1 | Parameterised database queries | Pass | Mongoose queries from typed values; name search regex-escaped (`escapeRegex`) |
| 5.3.5 | 1 | Context-specific encoding where not parameterised | Pass | Same |
| 5.3.6 | 1 | JSON injection | Pass | `JSON.stringify` only |
| 5.3.7 | 1 | LDAP injection | N/A | No LDAP |
| 5.3.8 | 1 | OS command injection | N/A | The app runs no commands |
| 5.3.9 | 1 | LFI / RFI | Pass | Storage keys generated by the server; the dev file route is off in production |
| 5.3.10 | 1 | XPath / XML injection | N/A | No XML |
| 5.4.1–5.4.3 | 2 | Memory safety, format strings, integer overflow | N/A / Pass | Managed runtime (5.4.1, 5.4.2 N/A); money is bounded integers checked by Zod and the DB validators (5.4.3 Pass) |
| 5.5.1 | 1 | Serialized objects integrity-checked | Pass | Signed tokens only (document links HMAC, device token hash) |
| 5.5.2 | 1 | XML parsers safe (XXE) | N/A | No XML parsing |
| 5.5.3 | 1 | Untrusted deserialization avoided | Pass | JSON with prototype keys removed |
| 5.5.4 | 1 | `JSON.parse` for JSON | Pass | — |

## V6 Stored cryptography

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 6.1.1 | 2 | Regulated private data encrypted at rest | Pass | Customer phone, email, address, ID-proof keys and wishlist phones (AES-256-GCM, B4/B6); Atlas storage encryption (database-hardening.md §4) |
| 6.1.2 | 2 | Health data encrypted | N/A | Measurements are not health data |
| 6.1.3 | 2 | Financial data encrypted | N/A | No card or bank numbers are stored (amounts and method names only) |
| 6.2.1 | 1 | Crypto fails securely | Pass | GCM tag check throws; decrypt failures logged, value hidden (`pii.decrypt_failed`) |
| 6.2.2 | 2 | Industry-proven algorithms | Pass | AES-256-GCM, HMAC-SHA256, HKDF, bcrypt (Node crypto, @node-rs/bcrypt) |
| 6.2.3 | 2 | Modes and IVs configured securely | Pass | GCM, 96-bit random IV, context as AAD |
| 6.2.4 | 2 | Algorithms and keys can be swapped | Fixed | Versioned ciphertexts and keys, rotation job (D-353); bcrypt cost upgraded at sign-in; argon2id replaced by bcrypt (D-368) |
| 6.2.5 | 2 | No insecure modes, ciphers or hashes | Pass | SHA-1 only for HIBP's protocol (not security-relevant) |
| 6.2.6 | 2 | Nonces never reused | Pass | Fresh random IV per encryption |
| 6.3.1 | 2 | CSPRNG | Pass | `crypto.randomBytes`, rejection sampling for digits |
| 6.3.2 | 2 | GUIDs are v4 from a CSPRNG | Pass | `crypto.randomUUID()` |
| 6.4.1 | 2 | Secrets management solution | Pass | Vercel sensitive env vars (encrypted, access-controlled, write-only); password manager + sealed copy for the data keys; Cloudinary encrypts stored files at rest |
| 6.4.2 | 2 | Key material not exposed to the app | **Owner** | See "Open" (KMS envelope encryption) |

## V7 Error handling and logging

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 7.1.1 | 1 | No credentials or session tokens logged | Fixed | B8 found invite, reset, document and wishlist tokens logged via the raw request path; now routes are logged as declared (`routeLabel`), strings scrubbed (b8-security "logs") |
| 7.1.2 | 1 | No other sensitive data logged | Pass | Redactor + scrubber; ids only (monitoring.md §1); tested with phone, email and address |
| 7.1.3 | 2 | Security events logged (auth, access, validation) | Fixed | `auth.login_failed`, `auth.account_locked`, `authz.denied`, `http.request` with the error `code` (validation failures included); audit rows for every listed action |
| 7.1.4 | 2 | Enough detail for an investigation timeline | Pass | `ts`, `requestId` (also in audit rows and the response header), actor id/type, route, status, duration |
| 7.2.1 | 2 | All authentication decisions logged | Pass | `user.login` audit (success/failure/denied with reason) + log events; no passwords or tokens |
| 7.2.2 | 2 | Access decisions loggable, failures logged | Pass | `access.denied` audit + `authz.denied` log for every 403 |
| 7.3.1 | 2 | No log injection | Fixed | JSON encoding; a client-supplied `x-vercel-id` that isn't a safe shape is replaced (b8-security) |
| 7.3.3 | 2 | Security logs protected from change | Fixed | Audit rows append-only in Mongoose **and** in the database grants (`bv_app` has no update/remove on `auditlogs`, b8-database); 2-year TTL; log drain access-controlled |
| 7.3.4 | 2 | Synchronised time, UTC | Pass | ISO UTC timestamps from platform clocks |
| 7.4.1 | 1 | Generic error message with a support id | Pass | `500 INTERNAL { requestId }`; driver messages never reach clients (`mongooseFailure`) |
| 7.4.2 | 2 | Exception handling across the codebase | Pass | Typed `ApiFailure`s; `apiRoute` catches the rest |
| 7.4.3 | 2 | Last-resort handler | Pass | `apiRoute` catch-all; `error.tsx`, `global-error.tsx` |

## V8 Data protection

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 8.1.1 | 2 | Sensitive data not cached by servers | Pass | `cache-control: no-store` on every API answer; dynamic pages |
| 8.1.2 | 2 | Server-side temporary copies protected or purged | Pass | Raw uploads in private `tmp/` deleted after finalise (+ the daily cron sweeps `tmp/` after 1 day); PDFs private, signed links; `documents/sent/` swept after 8 days (email.md, D-378) |
| 8.1.3 | 2 | Minimal request parameters | Pass | Typed bodies, no hidden fields |
| 8.1.4 | 2 | Detect and alert on abnormal request volumes | Fixed | Rate limits per endpoint + alerts A1, A3, A8 (contact views per user, 429 spikes) (monitoring.md §3) |
| 8.2.1 | 1 | Anti-caching headers for sensitive data | Pass | `no-store` |
| 8.2.2 | 1 | No sensitive data in browser storage | Pass | POS cart (localStorage, D-128) keeps names and **masked** phones only; kiosk wishlist in sessionStorage, cleared by the idle reset; no tokens (HttpOnly cookies) |
| 8.2.3 | 1 | Client data cleared when the session ends | Pass | SWR cache cleared on sign-out or user change (`CacheGuard`). Exception by design: the shared till's held carts survive a staff change (D-128) |
| 8.3.1 | 1 | No sensitive data in query strings | Fixed | Phone/email searches moved to `POST /api/customers/search`; `GET /api/customers` refuses them (D-359, b4 + b8 tests). Remaining URL tokens are single-use, short-lived links (invite, reset, document), not logged, and not sent cross-origin (`Referrer-Policy`) |
| 8.3.2 | 1 | Users can remove or export their data | Pass | Customer erasure (`DELETE /api/customers/[id]`, B4); staff deletion (`DELETE /api/users/[id]`); export on request from the profile and invoices |
| 8.3.3 | 1 | Clear language about collection and use | Pass | Kiosk and checkout collect only what booking needs. The privacy notice text is the owner's, with legal advice |
| 8.3.4 | 1 | Sensitive data identified, with a policy | Pass | `data-model.md` §4; retention in §8.3.8 |
| 8.3.5 | 2 | Access to sensitive data audited, without the data | Pass | `customer.contact.view`, `customer.id_proof.view` (critical rows, no values, b4 test) |
| 8.3.6 | 2 | Sensitive data overwritten in memory | N/A | Not controllable in a garbage-collected runtime; values live only for the request |
| 8.3.7 | 2 | Encryption with confidentiality and integrity | Pass | AES-GCM with AAD |
| 8.3.8 | 2 | Retention classified, old data deleted | Pass | Wishlists 2 h + purge; sessions 8 h; rate limits and idempotency by TTL; audit 2 years (B8 TTL); erasure anonymises at once; financial records kept `financialRetentionYears` (8). Open item (PROGRESS): the job that purges financial records after that (needs a maintenance user, database-hardening.md §3) |

## V9 Communication

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 9.1.1 | 1 | TLS everywhere, no fallback | Pass | Vercel HTTPS + HSTS (2 years, preload), `upgrade-insecure-requests` |
| 9.1.2 | 1 | Strong cipher suites | Pass | Vercel-managed TLS |
| 9.1.3 | 1 | TLS 1.2+ only | Pass | Vercel edge; Atlas minimum TLS 1.2 (database-hardening.md §4) |
| 9.2.1 | 2 | Trusted certificates | Pass | Public CAs for Atlas, Cloudinary, Resend, Meta; invalid certificates refused (`env.ts`) |
| 9.2.2 | 2 | TLS for all inbound and outbound connections | Fixed | Production refuses a MongoDB URI without TLS or with skipped checks (B8); all HTTP clients use https URLs |
| 9.2.3 | 2 | Encrypted connections to external systems authenticated | Pass | SCRAM-SHA-256 (required in the URI, B8), IAM, API tokens |
| 9.2.4 | 2 | Certificate revocation checked | Pass | Platform-managed edge certificates; the MongoDB driver's OCSP check can't be disabled (`tlsDisableOCSPEndpointCheck` refused) |

## V10 Malicious code

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 10.2.1 | 2 | No unauthorised phone-home or data collection | Pass | Outbound only to the listed services; Semgrep `--metrics off` |
| 10.2.2 | 2 | No unnecessary privacy permissions | Pass | `Permissions-Policy`: camera self (scanner/photos), no microphone, geolocation, payment, USB |
| 10.3.1 | 1 | Auto-updates signed and over secure channels | N/A | No auto-update feature |
| 10.3.2 | 1 | Integrity protection, no code from untrusted sources | Pass | No third-party scripts; nonce CSP; fonts self-hosted |
| 10.3.3 | 1 | Protection from subdomain takeover | Go-live | DNS review (see "Open") |

## V11 Business logic

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 11.1.1 | 1 | Flows in order, no skipped steps | Pass | Server `TRANSITIONS` table; every illegal transition × status refused (b5) |
| 11.1.2 | 1 | Realistic human timing | Pass | Throttles on sign-in, codes and lookups |
| 11.1.3 | 1 | Per-user business limits | Pass | Staff discount cap, `orders:discount_any` for more; payment ≤ balance; refunds ≤ paid |
| 11.1.4 | 1 | Anti-automation against excessive calls | Pass | Rate limits (contract §3), body size cap 100 KB |
| 11.1.5 | 1 | Limits against business risks | Pass | Never double-book (transaction + lock + re-check), server-side prices from StoreSettings, idempotent money POSTs |
| 11.1.6 | 2 | No TOCTOU or race conditions | Pass | 50-way checkout race, racing payments/claims/pairing, single-use tokens (b2, b5, b6) |
| 11.1.7 | 2 | Monitors unusual business events | Fixed | Daily double-booking scan in the cron (D-367) → `booking.overbooked` (alert A7); refunds, voids and contact views counted by alerts (B8) |
| 11.1.8 | 2 | Configurable alerting on automated attacks | Fixed | monitoring.md §3 thresholds (A1–A11) |

## V12 Files and resources

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 12.1.1 | 1 | No files large enough to fill storage | Pass | 5 MB checked at presign and again on the bytes at `complete` (Cloudinary can't pin size, D-378); the daily cron sweeps unfinished uploads |
| 12.1.2 | 2 | Decompression bombs | Pass | No archives accepted; images capped at 40 MP before decoding (`sharp` `limitInputPixels`, b3) |
| 12.1.3 | 2 | Per-user size and count quota | Pass | 5 MB each, 60 presigns per user per hour (`/api/uploads/presign`), ID proofs throttled per user |
| 12.2.1 | 2 | Type checked by content | Pass | Magic bytes; images re-encoded; PDFs parsed and refused with scripts or attachments (b3, b4) |
| 12.3.1 | 1 | Filenames not used for storage paths | Pass | Server-generated keys |
| 12.3.2 | 1 | Filenames can't reach local files | Pass | Display-only, folders and control characters stripped (`fileName` schema) |
| 12.3.3 | 1 | No RFI / SSRF through file metadata | Pass | Only uploads in our own bucket are read |
| 12.3.4 | 1 | Reflected file download | Pass | Server-set `Content-Disposition` names; JSON answers `attachment; filename="api.json"` (B8) |
| 12.3.5 | 1 | No OS commands with file metadata | Pass | None |
| 12.3.6 | 2 | No inclusion or execution of untrusted content | Pass | Files are stored, never executed or included |
| 12.4.1 | 1 | Untrusted files outside the web root, limited rights | Pass | Cloudinary `authenticated` storage, raw (never parsed); public only for re-encoded product photos |
| 12.4.2 | 1 | Antivirus scanning | Go-live | Cloudinary malware-detection add-on if available, else accepted risk (see "Open", D-378) |
| 12.5.1 | 1 | Only expected file types served | Pass | Vercel serves the build output only |
| 12.5.2 | 1 | Uploads never executed as HTML/JS | Pass | Different origin (Cloudinary CDN and API), fixed image or PDF content types |
| 12.6.1 | 1 | Outbound requests to an allow-list | Pass | Fixed hosts in code (HIBP, Resend, Meta Graph, Cloudinary); no user-supplied URLs fetched |

## V13 API and web services

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 13.1.1 | 1 | Same encoders and parsers everywhere | Pass | `apiRoute` for all routes |
| 13.1.3 | 1 | No sensitive data in API URLs | Fixed | See 8.3.1 (searches by POST); path tokens no longer logged (7.1.1) |
| 13.1.4 | 2 | Authorisation at URI and resource level | Pass | Permission per route + ownership/state checks in handlers |
| 13.1.5 | 2 | Unexpected content types rejected | Pass | `415` for non-JSON bodies (b1) |
| 13.2.1 | 1 | Only valid HTTP methods | Pass | Only exported methods answer; others `405` |
| 13.2.2 | 1 | Schema validation before input is accepted | Pass | Zod in `apiRoute` before the handler |
| 13.2.3 | 1 | Cookie-based APIs protected from CSRF | Pass | 4.2.2 |
| 13.2.5 | 2 | Incoming Content-Type checked | Pass | 13.1.5 |
| 13.2.6 | 2 | Headers and payload not modified in transit | Pass | TLS end to end |
| 13.3.1–13.3.2 | 1–2 | SOAP / XML schema | N/A | No SOAP or XML |
| 13.4.1–13.4.2 | 2 | GraphQL | N/A | No GraphQL |

## V14 Configuration

| ID | L | Requirement | Result | Evidence |
|---|---|---|---|---|
| 14.1.1 | 2 | Secure, repeatable build and deploy | Pass | CI + Vercel from Git; `npm ci` from the lockfile |
| 14.1.2 | 2 | Compiler hardening flags | N/A | No native code compiled by us |
| 14.1.3 | 2 | Server configuration hardened | Pass | Security headers (`next.config.ts`), CSP (`proxy.ts`), `poweredByHeader: false`, env validation |
| 14.1.4 | 2 | Redeploy or restore quickly from scripts/runbooks | Pass | Vercel redeploy; `db:indexes`; restore drill (database-hardening.md §6); runbooks.md §3 |
| 14.2.1 | 1 | Components up to date; dependency checker in the build | Pass | `npm audit --audit-level=high` gate (0 findings at B8, after a dev-tooling bump) |
| 14.2.2 | 1 | Unneeded features removed | Pass | `/dev/*` pages 404 in production; the mock layer, mock auth and the dev wishlist routes are deleted (go-live, D-369); the only dev API route left, `/api/dev/storage`, answers 404 in production |
| 14.2.3 | 1 | SRI for external assets | N/A | No external scripts or styles (fonts self-hosted) |
| 14.2.4 | 2 | Components from trusted, maintained repositories | Pass | npm registry; `npm audit signatures` (628 verified, 187 with attestations) |
| 14.2.5 | 2 | SBOM | Fixed | CI uploads a CycloneDX SBOM (`npm sbom`) per run (B8) |
| 14.2.6 | 2 | Third-party libraries' attack surface reduced | Pass | `server-only` boundaries; native/PDF packages external to the bundle; no client access to server modules (lint) |
| 14.3.2 | 1 | Debug modes off in production | Pass | Production build; no `unsafe-eval` in the production CSP |
| 14.3.3 | 1 | No version details in headers or responses | Pass | No `x-powered-by`; health answers `{ ok, time }` only (b8-security) |
| 14.4.1 | 1 | Content-Type with charset on every response | Pass | `application/json; charset=utf-8` |
| 14.4.2 | 1 | API responses `Content-Disposition: attachment` | Fixed | `apiRoute` sets `attachment; filename="api.json"` on JSON answers (B8, tested) |
| 14.4.3 | 1 | CSP | Pass | Nonce + `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` |
| 14.4.4 | 1 | `X-Content-Type-Options: nosniff` | Pass | `next.config.ts` |
| 14.4.5 | 1 | HSTS incl. subdomains | Pass | `max-age=63072000; includeSubDomains; preload` |
| 14.4.6 | 1 | Referrer-Policy | Pass | `strict-origin-when-cross-origin` |
| 14.4.7 | 1 | Not embeddable by other sites | Pass | `X-Frame-Options: DENY` + `frame-ancestors 'none'` |
| 14.5.1 | 1 | Only the methods in use | Pass | 13.2.1 |
| 14.5.2 | 1 | Origin header not used for authentication | Pass | Used only to refuse cross-site writes (CSRF), never to grant access |
| 14.5.3 | 1 | Strict CORS | Pass | No CORS headers at all: same-origin only |
| 14.5.4 | 2 | Proxy-added headers authenticated | Fixed | `X-Forwarded-For` trusted only with `TRUST_PROXY` (Vercel overwrites it); `x-vercel-id` used only when it has a safe shape (B8) |

---

## Changes made for this review (B8)

| Area | Change | Test |
|---|---|---|
| Logging | Structured logger; routes logged as declared (tokens in paths no longer logged); scrubbing; request id validated; security events | b8-security "logs" |
| Passwords | Pepper (HMAC key of the bcrypt pre-hash, D-368); breach check at sign-in forces a change | b8-security "pepper", "breached password" |
| Sessions | Staff idle 60 → 30 min | b1 idle test |
| Step-up | Inviting an Admin, issuing a reset link; always-on step-up checked before parsing | b8-matrix, b8-security, b2 |
| Data in URLs | `POST /api/customers/search`; GET refuses phone/email | b4, b8-security |
| Database | TLS + SCRAM-SHA-256 required; privileged users refused; no schema changes from the app; append-only grants; audit TTL | b8-database, b8-security |
| Crypto | Versioned data keys + rotation job | b8-security "rotation" |
| Headers | `Content-Disposition: attachment` on JSON | b8-security "health check" |
| Monitoring | Slow queries, cron outcome, daily double-booking scan | b8-security |
| CI | Dependency audit, signatures, SBOM, gitleaks, Semgrep | `.github/workflows/ci.yml` |
| Dev leftovers | Dev wishlist routes 404 on Vercel production | b8-security |
