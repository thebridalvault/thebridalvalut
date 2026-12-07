# Data model (MongoDB Atlas via Mongoose)

**This file is canonical for backend work (D-229).** It reconciles:
- the entity sketches and phase notes in `docs/01-analysis/schema-gaps.md` (§4, §7–§12),
- the validators in `src/validators/*`,
- the DTOs in `src/services/types.ts`,
- the decisions from D-228 onward.

## Conventions
- **Models.** They live in `src/models/<Name>.ts` and start with `import 'server-only'`. Each model has a DTO mapper in `src/server/dto/*`. Handlers never return raw documents.
- **Money.** Integer minor units, stored as a Mongoose `Number` with an integer validator, ≥ 0 unless stated.
- **Days.** `Date` at 00:00Z (UTC midnight); `YYYY-MM-DD` on the wire. **Instants.** `Date`.
- **Timestamps.** Every collection has `createdAt` and `updatedAt` (`timestamps: true`), except the append-only collections (they get `at`) and TTL-only collections.
- **Atlas.** Must run as a replica set (transactions, D-13). M10 or larger in production, with continuous backup.
- **Enums.** Every enum comes from one shared constant, so the client and server can't drift:

  | Enum | Source |
  |---|---|
  | `BOOKING_STATUSES`, `BLOCKING_STATUSES` | `src/lib/booking-status.ts` (moves to `src/lib/constants.ts` in B0) |
  | `RETURN_CONDITIONS`, `CANCEL_REASONS` | `src/lib/booking-constants.ts` |
  | `ID_PROOF_KINDS` | `src/lib/customer-constants.ts` |
  | `PRODUCT_STATUSES`, `TRACKING_MODES`, `RENTAL_PRICE_UNITS` | `src/validators/product.ts` |
  | `PAYMENT_KINDS` | `src/validators/booking.ts` (+ `refund`, `deposit_refund`) |
  | `TAX_MODES`, `DEPOSIT_RULE_TYPES`, `LATE_FEE_TYPES` | `src/validators/settings.ts` |
  | `ROLES`, `USER_STATUSES` | `src/validators/user.ts` |
  | `WISH_MODES` | `src/lib/kiosk-constants.ts` |

## 1. Collections

### Auth and access

#### `users`: User
| Field | Type | Notes |
|---|---|---|
| `name` | string ≤ 80 | |
| `email` | string, lowercase | **unique** |
| `phone` | string? ≤ 30 | Mobile with `+` and country code; required on invite, absent on older accounts (D-322). The invite goes there on WhatsApp (D-320) |
| `role` | `admin \| staff` | |
| `status` | `invited \| active \| deactivated` | Only someone who never accepted their invite is hard-deleted (D-321) |
| `deletedAt` | Date? | D-321: deleted by an admin. Email becomes `deleted-<id>@deleted.invalid`; phone, password, MFA and token erased; status `deactivated`; the name stays for history. Hidden from every list and admin action |
| `passwordHash` | string?, `select: false` | **bcrypt** (`@node-rs/bcrypt`, cost 12, D-368) over base64 HMAC-SHA256(pepper, NFKC password); `p2:` prefix when peppered. Null until the invite is accepted. Upgraded on sign-in when the cost or pepper changes |
| `passwordChangedAt` | Date? | B1 |
| `failedLoginCount`, `lockedUntil` | int, Date? | B1: consecutive wrong passwords; the 10th locks for 30 min (D-264) |
| `token` | `{ hash, purpose: invite \| reset, expiresAt, usedAt? }?` | One active token (D-03). `hash` = SHA-256 of 32 random bytes. Invite 72 h (`inviteExpiryHours`), reset **30 min** (B2, D-272). On use `usedAt` is set and the hash kept, so a reuse answers `INVITE_USED` (D-271); deactivation or revoke removes it |
| `sessionVersion` | int, default 0 | Bumped on: deactivate, role change, password reset, MFA reset, "sign out everywhere" (D-233) |
| `mfa` | `{ enabled, secretEnc?, pendingSecretEnc?, enabledAt?, recoveryCodeHashes: string[], lastUsedStep? }` | `secretEnc` is **AES-256-GCM** (§4, context `user:<id>:mfa`). Recovery codes: 10 × `xxxxx-xxxxx`, stored as `pepperHash`, each `$pull`ed when used (D-275). `lastUsedStep` (B2, `select: false`) blocks TOTP replay |
| `lastLoginAt`, `lastLoginIpHash` | Date?, string? | IP as `pepperHash` only |
| `knownDevices` **B7** | `{ key, lastSeenAt }[]` ≤ 10 | `pepperHash` of "Browser on OS" (never the raw user agent); a sign-in from a new one emails `new-sign-in` (D-340) |
| `createdBy` | ObjectId → User? | |

Indexes: `{ email: 1 }` unique · `{ 'token.hash': 1 }` sparse unique · `{ status: 1, role: 1 }`.

B1: `strict: 'throw'`; `passwordHash`, `token`, `mfa.secretEnc`, `mfa.pendingSecretEnc` and `mfa.recoveryCodeHashes` are `select: false` and stripped by `toJSON`/`toObject`.

#### `authsessions`: AuthSession (new, D-233)
One document per sign-in. It backs the device list and revocation.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Public handle (session list, revoke); `UserActor.sid` |
| `tokenHash` | string, **unique** | `sha256(sid)`; the JWT carries the random 32-byte `sid` (D-265) |
| `userId` | ObjectId → User | |
| `sessionVersion` | int | `User.sessionVersion` at sign-in; a mismatch ends the session |
| `createdAt`, `lastSeenAt` | Date | `lastSeenAt` is updated by the guard at most every 60 s; the session poll doesn't touch it |
| `userAgent` | string ≤ 200 | Parsed to "Chrome on macOS" for display |
| `stepUpAt` | Date? | B2: last `POST /api/auth/step-up` on this device; sensitive routes accept it for 5 min (D-273) |
| `ipHash` | string | SHA-256 of the IP + a secret pepper. The raw IP is never stored |
| `revokedAt`, `revokedReason` | Date?, `signout \| idle \| user_inactive \| session_version \| admin \| self` | |
| `expiresAt` | Date | `createdAt` + 8 h (D-66, D-255) |

Indexes: `{ userId: 1, revokedAt: 1 }` · **TTL** `{ expiresAt: 1 }, expireAfterSeconds: 0`.

#### `kioskdevices`: KioskDevice
| Field | Type | Notes |
|---|---|---|
| `name` | string ≤ 60 | |
| `pairingCodeHash` | string? | SHA-256 of the 8-digit code. Valid 10 min. Cleared on pair |
| `pairingExpiresAt` | Date? | |
| `deviceTokenHash` | string? | SHA-256 of the 32-byte cookie value |
| `pairedAt`, `lastSeenAt`, `revokedAt` | Date? | `lastSeenAt` throttled to 5 min |
| `createdBy` | ObjectId → User | |

Indexes: `{ deviceTokenHash: 1 }` sparse unique · `{ pairingCodeHash: 1 }` sparse.

### Store configuration

#### `storesettings`: StoreSettings (single document, `_id: 'store'`)
The shape is `storeSettingsSchema` (`src/validators/settings.ts`). Fields:

| Group | Fields |
|---|---|
| Profile | `storeName`, `address`, `phone`, `email`, `taxId?`, `timezone`, `locale` |
| Money | `currency`, `currencyMinorDigits`, `tax { mode, rates[{ id, label, percentBp }], defaultRateId }`, `paymentMethods[]` |
| Rental | `rental { defaultBufferDays, depositRule, lateFee, requireFullPaymentAtPickup, minAdvanceBp?, earlyPickupDays? }` |
| Numbering and terms | `invoice { prefix, nextNumber, resetsYearly, bookingPrefix, receiptPrefix }`, `terms { version, text, refundPolicy? }` |
| Email | `emailSender { fromName, fromAddress }` (`reviewUrl` removed with the thank-you email, D-383) |
| WhatsApp | `whatsapp { enabled, defaultCountry, languages[], defaultLanguage, pickupReminder { daysBefore, at }, returnReminder { daysBefore, at }, overdue { dailyFor, thenEvery, max }, quietHours { start, end }, supportPhone?, templateNames?, optOutWords[], emailFallback }` (docs/whatsapp/plan.md §9) |
| Limits | `wishlistTtlHours`, `inviteExpiryHours`, `staffMaxDiscountPercent` |
| Kiosk | `kiosk { showPrices, idleSeconds, exitPinHash? }` |
| Versioning | `version` |

Additions and derived values:
- **New:** `security { requireStaffMfa: false }` (D-231).
- `exitPinHash` is **bcrypt** (cost 12, D-368). The DTO exposes only `exitPinSet`.
- `currencyLocked` and `invoiceMinNextNumber` are **derived on read**, never stored. They come from "any order exists" and the `invoice:<year>` counter.
- The server bumps `terms.version` whenever `terms.text` changes.

#### `categories`: Category
| Field | Notes |
|---|---|
| `name` | ≤ 40; **unique** case-insensitive (collation strength 2) |

`productCount` is computed. Delete is refused while products use the category (D-80).

#### `products`: Product
Built from `productCreateSchema` plus server fields.

| Field | Type | Notes |
|---|---|---|
| `name` | string ≤ 120 | |
| `sku` | string, upper-case | **unique** |
| `barcode` | string, upper-case | **unique** |
| `category` | ObjectId → Category | |
| `description?` | string ≤ 2000 | |
| `tracking` | `unique \| quantity` | |
| `stockQty` | int 0–9999 | Edits need 1+; a sale that takes the last unit leaves 0 (B5, D-305) |
| `sellable`, `rentable` | bool | |
| `salePrice?`, `rentalPrice?`, `depositAmount?`, `costPrice?` | money | `costPrice` is Admin-only in DTOs |
| `rentalPriceUnit` | `per_rental \| per_day` | |
| `bufferDays?` | int 0–30 | Overrides the store default |
| `size?`, `colour?` | string | |
| `tags[]` | ≤ 12 | |
| `images[]` | `{ key, url, alt, placeholder?, isPrimary }`, ≤ 8 | `key` is the public storage key (`products/<32 hex>.webp`); `url` is the Cloudinary CDN URL; `placeholder` is a ≤ 1 KB data URI. The pre-validate hook keeps exactly one `isPrimary` (the first unless another is marked) |
| `showOnKiosk`, `featured?` | bool | |
| `status` | `active \| archived \| out_of_service \| lost` | |
| `usableQty` | int 0–`stockQty` | Stored, as in the mock. A damaged or lost return decrements it, and at 0 an active product becomes `out_of_service` (E5, E6; audited). Admin edits restore it |
| `version` | int | Edit lock |
| `availabilityRev` | int | Checkout lock counter (handoff §5) |

Indexes: `{ sku: 1 }` unique · `{ barcode: 1 }` unique · `{ category: 1, status: 1 }` · `{ status: 1, showOnKiosk: 1, featured: 1 }` · text index `{ name, sku, barcode, tags }` (or Atlas Search) · `{ name: 1, _id: 1 }` with collation en/2 (list sort; replaced `{ name: 1 }`, which a collated sort can't use, docs/performance).

### People

#### `customers`: Customer
Encrypted in B4 (D-291, `src/server/customer-pii.ts`): `*Enc` fields are AES-256-GCM `v1.…` with AAD `customer:<id>:<field>` (ID proofs: `customer:<id>:id_proof:<proofId>`); indexes are blind (HMAC of an HKDF subkey). The model never sees a plaintext contact value.

| Field | Type | Notes |
|---|---|---|
| `name` | string ≤ 80 | Plaintext (B4 prompt): name search and sort |
| `phoneEnc?` | ciphertext | |
| `phoneIndex?` | blind index of the last 10 digits | **Unique** (partial: where present). One number, one customer (D-125, D-294) |
| `legacyPhoneIndex?` | same | Only for duplicates that existed before B4 (migration, seed); searchable, merged away |
| `emailEnc?`, `emailIndex?` | ciphertext, blind index of the lower-cased email | Not unique |
| `addressEnc?` | ciphertext | The screens don't ask for it yet |
| `notes?` | ≤ 1000 | Plaintext (B4 prompt) |
| `measurements?`, `measuredOn?` | | Plaintext (B4 prompt). The current measurements |
| `measurementHistory[]` | `{ measuredOn, values, recordedBy, recordedAt }` | |
| `idProofs[]` | `{ _id, kind, fileName, contentType, size, storageKeyEnc, uploadedBy, uploadedAt }` | Files in **private** storage, Cloudinary `authenticated` (`id-proofs/<32 hex>.webp\|pdf`); the key is sealed and never leaves the server |
| `anonymisedAt?`, `retainUntil?` | Date | Erasure (D-295): personal fields removed; orders and payments kept until `retainUntil` |
| `mergedInto?` | ObjectId → Customer | Merge tombstone (D-297): 404 everywhere |
| `notifications.whatsapp?` | `{ optIn, optInAt, optInSource: pos\|admin\|kiosk, optInBy, optOutAt, optOutReason: customer_stop\|staff\|unreachable, status: ok\|unreachable, language?, phoneEnc?, phoneIndex? }` | WhatsApp consent (docs/whatsapp §7). `phoneEnc`/`phoneIndex` only when the WhatsApp number differs from the phone (AAD `customer:<id>:whatsapp_phone`). Removed on erasure |

Indexes: `{ phoneIndex: 1 }` unique partial (queries repeat `$type: 'string'` so it can be used) · `{ legacyPhoneIndex: 1 }` sparse · `{ emailIndex: 1 }` sparse · `{ 'notifications.whatsapp.phoneIndex': 1 }` sparse (inbound replies) · `{ name: 1 }` (collation en/2, list sort) · `{ createdAt: -1 }`. Removed in B4: the plaintext `phone`, `email`, `address`, `phoneKey`, `idProofs.storageKey` and the text index (`npm run db:encrypt-customers`, D-296).

### Orders, bookings and money

#### `orders`: Order (D-06, D-191)
A mixed cart creates **two** orders in one transaction.

| Field | Type | Notes |
|---|---|---|
| `kind` | `sale \| rental` | |
| `number` | string | Sale: the invoice number from `invoice:<year>`. Rental: the booking number. **Unique**, immutable |
| `customerId?` | ObjectId → Customer | Required for rental |
| `saleLines[]` | `{ productId, nameSnapshot, skuSnapshot, qty, unitPrice, discount, tax }` | |
| `bookingIds[]` | ObjectId → Booking | |
| `totals` | `{ subtotal, discount, tax, total, depositDue, taxRate: { label, percentBp } \| null, taxMode }` | **Snapshot.** `taxRate` closes the schema-gaps §11 gap |
| `status` | `open \| paid \| partially_paid \| void` | **Derived** from the payments ledger and re-stored in each money transaction (B5, D-307); `void` by the void action only |
| `termsVersion?` | int | Rental orders (closes the §11 gap) |
| `idempotencyKey` | string | **Unique** (scoped `actorId:key`) |
| `createdBy` | ObjectId → User | |
| `salesStaffId?` | ObjectId → User | D-207 |
| `wishlistId?` | ObjectId | |
| `void?` | `{ at, by, reason }` | E26 |
| `ledgerRev` | int | B5 order lock: every action on the order or its bookings bumps it first in its transaction (D-300) |
| `opKeys[]` | string, last 100 | `actorId:Idempotency-Key` of applied actions, so a crash re-run doesn't act twice (D-300) |

Indexes: `{ number: 1 }` unique · `{ idempotencyKey: 1 }` unique · `{ createdAt: -1, _id: -1 }` (list order) · `{ customerId: 1, createdAt: -1 }` · `{ salesStaffId: 1, createdAt: -1 }` · `{ createdBy: 1, createdAt: -1 }` · `{ status: 1 }`.

#### `bookings`: Booking
| Field | Type | Notes |
|---|---|---|
| `bookingNumber` | string `BK-YYYY-000001` | **Unique** |
| `orderId` | ObjectId → Order | |
| `customerId` | ObjectId → Customer | |
| `status` | `reserved \| picked_up \| returned \| completed \| cancelled` | `draft` exists in `BOOKING_STATUSES` but is never stored by the server (no cart holds, D-20) |
| `lines[]` | `{ productId, nameSnapshot, qty, unitPrice, depositAmount, bufferDays, priceUnit, rentalDays, lineTotal, startDate, endDate, blockedFrom, blockedUntil, returnedAt?, returnedOn?, condition? }` | **Windows live on the lines** (D-07). The price, deposit and buffer are snapshots (D-21). Lines live here (not a separate collection) so status and windows change together |
| `extensions[]` | `{ fromEnd, toEnd, by, at, fee }` | |
| `pickup?` | `{ at, by, idChecked, idNote?, photoKeys[], note?, overrideReason? }` | |
| `cancellation?` | `{ at, by, reason, note? }` | |
| `notes?`, `completedAt?`, `completedOn?` | | `completedOn` = the store day cleaning was marked done (T7) |
| `pickedUpOn?` | day | B5: an early pickup's store day; each line's window starts there (D-306) |
| `rentalTotal`, `depositTotal` | money, **derived** | Σ `lines.lineTotal`, Σ `lines.depositAmount`, recomputed on every save |
| `backdate?` | `{ by, reason }` | |

Indexes:
- `{ bookingNumber: 1 }` unique
- **`{ 'lines.productId': 1, status: 1, 'lines.blockedFrom': 1, 'lines.blockedUntil': 1 }`**: the overlap query `status ∈ BLOCKING_STATUSES ∧ blockedFrom ≤ req.blockedUntil ∧ blockedUntil ≥ req.blockedFrom`
- `{ status: 1, 'lines.startDate': 1 }` (pickups due)
- `{ status: 1, 'lines.endDate': 1 }` (returns and overdue)
- `{ customerId: 1, createdAt: -1 }`
- `{ orderId: 1 }`
- `{ status: 1, 'lines.blockedUntil': 1 }` (due back, overdue, cleaning ends) · `{ createdAt: -1, _id: -1 }` (list order)

**Pre-validate hook (B0, D-253).** Stored data can't disagree with itself:
- `blockedFrom = startDate` (or `pickedUpOn` when earlier, B5); `blockedUntil = endDate + bufferDays`, or `returnedOn + bufferDays` once returned (`returnedOn` alone when lost), capped at `completedOn`, never before `blockedFrom`. Handlers set dates, `returnedOn` and `completedOn`; never the window.
- On create only: `rentalDays = end − start + 1` and, if the handler didn't price it, `lineTotal = unitPrice × qty (× rentalDays per day)`. Both are snapshots after that (extension fees use them, D-154).
- `rentalTotal`, `depositTotal` recomputed on every save.
- Availability: `getAvailability()` in `src/server/availability.ts` (D-252).

#### `payments`: Payment (**append-only**, D-19)
| Field | Type | Notes |
|---|---|---|
| `orderId` | ObjectId | |
| `bookingId?` | ObjectId | |
| `kind` | `sale \| rental \| deposit \| deposit_refund \| refund \| late_fee \| damage_charge \| extension_fee` | |
| `direction` | `in \| out` | `amount` is always > 0 |
| `amount` | money | |
| `method` | string | In settings, or `"Deposit offset"` (server-only) |
| `reference?`, `note?` | string | |
| `takenBy` | ObjectId → User | |
| `at` | Date | |
| `receiptId?` | ObjectId | |

The Mongoose schema rejects updates and deletes (`pre('updateOne' | 'deleteOne')` throws). Corrections are new opposite entries.

Indexes: `{ orderId: 1, at: 1 }` · `{ bookingId: 1, at: 1 }` · `{ at: -1 }` (reports) · `{ takenBy: 1, at: -1 }`.

**Collection validators (B5, D-301).** `bookings` and `payments` also carry a MongoDB `$jsonSchema` validator (`src/server/db-validators.ts`, applied by `npm run db:indexes`): required fields, enums, whole-number money (`multipleOf: 1`, ≥ 0; payment amount ≥ 1) and, on bookings, `$expr` that every line has `endDate ≥ startDate` and `blockedUntil ≥ blockedFrom`. A write that skips Mongoose still can't break them.

#### `receipts`: Receipt (D-192)
`{ number (RCP-…, unique), bookingId, orderId, paymentIds[], total, at, takenBy }`. Append-only.

#### `returnrecords`: ReturnRecord
`{ bookingId, lineIndex, returnDate (day), returnedAt, condition, damageNotes?, photoKeys[], lateDays, lateFee, lateFeeOverride?: { amount, reason, by }, damageCharge, depositRefunded, processedBy }`. Append-only.

Index: `{ bookingId: 1, lineIndex: 1 }` unique.

#### `counters`: Counter
`{ _id: 'invoice:2026' | 'booking:2026' | 'receipt:2026' | 'cron:daily:2026-11-17', seq }`. Bumped with `findOneAndUpdate({ $inc: { seq: 1 } }, { upsert: true, session })` inside the creating transaction (D-193).

### Kiosk

#### `wishlists`: Wishlist (D-17, D-184–D-188)
| Field | Type | Notes |
|---|---|---|
| `code` | 6 chars from `WISHLIST_CODE_ALPHABET` | Unique among open lists |
| `seq` | int | Queue order, from the `wishlist` counter |
| `items[]` | `{ productId, mode: rent \| sale, note?, addedAt }` | No prices stored |
| `customerName`, `phone`, `phoneKey` | string | |
| `eventDate?` | day | |
| `deviceId` | ObjectId | |
| `createdKey` | string | The Idempotency-Key, unique per device |
| `status` | `open \| claimed \| dismissed \| expired` | `expired` is computed when `expiresAt < now` |
| `claimedBy?`, `claimedAt?`, `orderId?`, `dismissedBy?`, `dismissedAt?` | | |
| `expiresAt` | Date | |
| `purgeAt` | Date | `expiresAt` + 30 d |

Indexes: `{ code: 1 }` unique partial (`status: 'open'`) · `{ status: 1, createdAt: 1, seq: 1 }` · `{ phoneKey: 1 }` · `{ deviceId: 1, createdKey: 1 }` unique · **TTL** `{ purgeAt: 1 }, expireAfterSeconds: 0`.

### Infrastructure

#### `idempotencyrecords`: IdempotencyRecord (D-14)
`{ _id: sha256(actorType:actorId:route:key), requestHash, status: 'in_progress' | 'done', response?: { status, body }, createdAt }`.

The handler inserts `in_progress` first (a duplicate key means a replay or a request still running) and writes the response inside the same transaction as the change. **TTL** `{ createdAt: 1 }, expireAfterSeconds: 86400`.

#### `ratelimits`: RateLimit (D-243)
`{ _id: '<route>:<subjectHash>:<windowStart>', count, expiresAt }`, using `$inc` with upsert. **TTL** on `expiresAt`. Subjects (email, IP) are stored hashed.

#### `uploads`: Upload (D-238)
`{ _id: uploadId, kind, userId, customerId?, contentType, size, tmpKey, status: 'pending' | 'used', createdAt }`. **TTL** `{ createdAt: 1 }, expireAfterSeconds: 3600`. The daily cron removes `tmp/` uploads after 1 day (D-378).

#### `auditlogs`: AuditLog (**append-only**)
`{ at, action, outcome: success | failure | denied, actorType: user | device | system | anonymous, actorId?, actorRole?, entity, entityId?, before?, after?, reason?, ipHash?, userAgent?, requestId?, meta? }` (B1, D-267).

#### `systemflags`: SystemFlag (B1)
`{ _id: string, at }`. One-time operations made race-safe by a unique insert: `bootstrap` (first-admin setup).

`before`, `after` and `meta` are **redacted** (§4), including any key that reads like a secret. Hooks refuse every Mongoose update or delete path, including document `updateOne/deleteOne` and `bulkWrite` (security.md §8). Indexes: `{ entity: 1, entityId: 1, at: -1 }` · `{ actorId: 1, at: -1 }` · `{ action: 1, at: -1 }`. There is no TTL: the audit log is kept indefinitely (open question OQ-B6).

#### `emaillogs`: EmailLog
`{ kind, dedupeKey?, bookingId?, orderId?, userId?, toHash, sentAt, providerId?, status: queued | sent | failed, attempts, error? }`. The address is hashed, so the log holds no PII. B7 (D-339): an email that must go once carries a `dedupeKey`. Since the WhatsApp change (D-382) only the fallback emails do, keyed `fallback:<notificationId>`. The row is inserted as `queued` **before** the provider is called; a `failed` row is retried by a later run up to 3 attempts; a `queued` row left by a crash is never re-sent (at most once). Test sends log as `test:<template>`.

Index: `{ dedupeKey: 1 }` unique partial (string keys only) · `{ sentAt: -1 }` · `{ bookingId: 1, kind: 1 }`. (B7 replaced the old `{ kind, bookingId }` unique index, which refused a second sale thank-you; `npm run db:indexes` drops it.)

#### `notifications`: Notification (customer WhatsApp outbox, docs/whatsapp §5)
`{ type, dedupeKey, bookingId?, orderId?, paymentId?, receiptId?, customerId?, document?, templateName?, language?, params[{ key, value }]?, amounts?, filename?, mediaId?, mediaUploadedAt?, phoneLast4?, status, phase?: preparing|calling, unknownOutcomeUntil?, providerMessageId?, attempts, nextAttemptAt, scheduledFor, lockedUntil?, lastError?{ code, title }, sentAt?, deliveredAt?, readAt?, failedAt?, pricing?{ category, type, model, billable }, resendOf?, emailFallback?{ status, at }, createdBy? }`.

- **Status:** `queued | sending | sent | delivered | read | failed | skipped_no_consent | skipped_no_phone | skipped_not_allowed | skipped_disabled | cancelled`.
- **Written with its event**, in the same transaction.
- **Sending once:**
  - `dedupeKey` is unique, so a message is created once.
  - A message is claimed atomically from `queued` to `sending`.
  - A send during `calling` is never retried blindly.
- **Stored data:** the number is never stored, only its last four digits. `params` and `amounts` are what the customer was told.
- **Indexes:**
  - `{ dedupeKey: 1 }` unique
  - `{ status: 1, nextAttemptAt: 1 }`
  - `{ providerMessageId: 1 }` unique partial
  - `{ bookingId: 1, createdAt: -1 }`, `{ orderId: 1, createdAt: -1 }`, `{ customerId: 1, createdAt: -1 }`
  - `{ createdAt: -1 }`, `{ type: 1, createdAt: -1 }`

#### `whatsappinbounds`: WhatsAppInbound
`{ waMessageId, customerId?, bookingId?, notificationId?, type, textEnc?, optOut, receivedAt, seenAt?, seenBy? }`.

- **What it holds:** customer replies.
- **The text:** sealed with AAD `customer:<id>:reply:<waMessageId>`. A reply from an unknown number keeps no text.
- **Indexes:**
  - `{ waMessageId: 1 }` unique (Meta redelivers)
  - `{ bookingId: 1, receivedAt: -1 }`
  - `{ customerId: 1, receivedAt: -1 }`
  - TTL 365 days on `receivedAt`
- **Erasure:** the customer's replies are deleted.

#### `whatsapptemplates`: WhatsAppTemplate
`{ name, language, status, category?, reason?, metaTemplateId? }`. Meta's last template status, from the `message_template_status_update` webhook (Settings › WhatsApp). Index: `{ name: 1, language: 1 }` unique.

## 2. Relationships
```
User 1─* AuthSession                      User 1─* Order(createdBy), Payment(takenBy), AuditLog(actor)
Customer 1─* Order 1─* Booking 1─* ReturnRecord (per line)
Order 1─* Payment *─1 Receipt *─1 Booking
Product 1─* Booking.lines (snapshot, by productId)     Category 1─* Product
KioskDevice 1─* Wishlist ─0..1 Order (orderId)        Upload ─> Product.images / Booking photoKeys / Customer.idProofs
```
Deletes:
- Users, products, customers and orders are never hard-deleted. Products are archived; customers are anonymised.
- ID-proof objects are deleted from storage on remove or anonymise.

## 3. TTL summary
| Collection | TTL |
|---|---|
| `idempotencyrecords` | 24 h after `createdAt` |
| `whatsappinbounds` | 365 days after `receivedAt` |
| `wishlists` | 30 days after `expiresAt` (`purgeAt`) |
| `ratelimits` | at the end of the window |
| `uploads` | 1 h; storage `tmp/` after 1 day (daily cron) |
| `authsessions` | at `expiresAt` (8 h) |
| `users.token` | Not a TTL. Checked against `expiresAt` and cleared on use |
| `kioskdevices.pairingCode*` | Not a TTL. 10 min, checked on pair |

## 4. Encryption, hashing and redaction
| Data | Protection |
|---|---|
| Passwords, kiosk exit PIN | **bcrypt** (`@node-rs/bcrypt`, cost 12; passwords pre-hashed with the pepper, D-368) |
| Invite, reset, device and pairing tokens; recovery codes; idempotency scope | **SHA-256** of high-entropy random values (fast hashing is fine for random secrets) |
| TOTP secret | **AES-256-GCM** at the application level: `v1.<iv>.<tag>.<ct>` with a context bound as AAD; HKDF subkeys of `DATA_ENCRYPTION_KEY` (32 bytes, base64) for encryption and blind indexes (D-241, D-268) |
| ID proofs, booking condition photos | **Cloudinary `authenticated` assets** (D-378): never on a public URL; encrypted at rest by Cloudinary. Reached only through expiring signed download links (5 min for ID proofs, 15 min for photos) |
| Product images | Cloudinary public `upload` assets on its CDN. EXIF stripped by `sharp` |
| Customer phone, email, address, ID-proof storage keys | **Field-level AES-256-GCM (B4, D-291)**, AAD `customer:<id>:<field>`. Exact lookups through blind indexes (`phoneIndex` unique, `legacyPhoneIndex`, `emailIndex`). Responses mask them; full values only from `GET …/contact` (`customers:read_pii`, audited) |
| Customer name, measurements, notes | Plaintext under Atlas at-rest encryption (the B4 prompt: name search; not identifying alone). Kept out of logs; audits name fields only |
| IP addresses, rate-limit subjects, email-log recipients | Peppered SHA-256 (`HASH_PEPPER` env) |
| Audit `before/after` | Redacted keys: `passwordHash`, `token`, `mfa`, `exitPin*`, `phone`, `email`, `measurements`, `idProofs`, `storageKey` |
| Secrets | Validated env only (`src/server/env.ts`, Zod). Never committed. Vercel encrypted env vars |

Env (B0 schema, B1 changes): `APP_URL` (replaces `AUTH_URL`), `TRUST_PROXY`, `MONGODB_URI`, `AUTH_SECRET`, `SETUP_TOKEN` (32+), `DATA_ENCRYPTION_KEY`, `HASH_PEPPER`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM_DOMAIN`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (D-378, replacing the S3 variables), `MAINTENANCE_MODE`.

## 5. Reconciliation with the frontend
| Item | Action (phase) |
|---|---|
| `src/validators/{product,booking,customer,kiosk}.ts` were written from the contract (D-99, D-120, D-125, D-165) | Models follow these schemas. Differences are recorded here (B0) |
| `productImageSchema.url` | Add `key` to the stored image. The DTO keeps `url` (B3) |
| `pickupSchema.photos`, `returnLineSchema.photos` (`photoUrl`) | Carry upload keys from `uploads/complete`. The server checks that each key belongs to a used `booking_photo` upload from the same actor (B5) |
| `OrderDTO` lacks `termsVersion` and the tax rate (schema-gaps §11) | Stored on Order and added to the DTO (B5) |
| `StoreSettings.security.requireStaffMfa` | Settings › Security tab (B2, D-277). B2 also adds `updatedBy`; reads fill missing fields from `SETTINGS_DEFAULTS` (D-270) |
| `BookingStatus` includes `draft` | Never written by the server |
| Interim homes: `booking-status.ts`, `day.ts`, `services/mock/availability.ts` | **Done (B0):** moved to `src/lib/{constants,dates,availability}.ts`; the old paths re-export |

### B0 prompt vs the frontend contract (D-251)
The B0 prompt describes field names and a single-booking design; the screens and their types were built on the contract below. Per the working rules the contract wins (no security impact), and each difference is listed here.

| B0 prompt | Kept (contract) | Why |
|---|---|---|
| `category` enum (`bridal_dress` … `other`) | `category` → Category collection (D-80); the enum is `PRODUCT_CATEGORIES`, starter values | Settings › Categories edits them; products store an id |
| `totalQuantity`, `isRentable`, `isForSale`, `securityDeposit`, `color`, `isActive` | `stockQty` (+ `usableQty`), `rentable`, `sellable`, `depositAmount`, `colour`, `status` (`active`/`archived`/`out_of_service`/`lost`) | `ProductDTO` and every inventory screen |
| `barcode` defaults to `sku` | Done in the model hook; the form still asks for it | — |
| Customer `phone` unique, `email` unique when present | B4: `phoneIndex` **unique** (D-294, supersedes D-244) with `legacyPhoneIndex` for older duplicates; email not unique | The profile's Duplicates card + merge match on phone or email |
| Measurements `heightCm`, `bustCm`, `waistCm`, `hipsCm`, `shouldersCm`, `notes`, `measuredAt` | `bust`, `waist`, `hips`, `height` (cm) + `measuredOn`, with history | `MEASUREMENT_FIELDS`, profile and quick add; no UI for shoulders |
| Booking `orderId` like `BV-YYMMDD-XXXX`; one booking holds sale and rental items with `subtotal`, `discount`, `totalAmount`, `amountPaid`, `paymentStatus` | Separate bills (D-191): a sale **Order** (`TBV-…`) and a rental Order + **Booking** (`BK-YYYY-000001`, D-193); money in the append-only Payment ledger; `paymentStatus` derived (`PAYMENT_STATUSES`) | Owner's own choice (D-191–D-196); POS bill tabs, receipts, invoices |
| Item `depositAmount` per unit | Per line (all units) | `lineDeposit()` in `src/lib/pricing.ts`, invoices |
| Sale items: clear dates | Sale lines never reach a Booking; the validator rejects dates on sale lines | D-191 |
| Availability index `status + productId + window` | `productId + status + window` | Equality field first (ESR); same query, tighter scans |
| `getAvailability` in `src/lib/availability.ts` | `src/server/availability.ts` | `src/lib/availability.ts` is client-safe; the query needs Mongo (D-252) |
