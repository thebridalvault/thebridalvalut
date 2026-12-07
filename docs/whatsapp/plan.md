# Customer notifications move from email to WhatsApp

> **Status (2026-12-04):** the code is built and tested. The decisions are D-382 to D-390 in `docs/DECISIONS.md`. Owner steps before go-live are in [setup-guide.md](setup-guide.md) and go-live.md O12. The template text is in [templates.md](templates.md). Where the code differs from this plan:
> - The POS consent box sits in the checkout panel, not the quick-add drawer.
> - The `notification.bill_sent` and `notification.resend` audit rows keep their facts in `after`, so the booking history can show them.
> - Overdue reminders use the return reminder's time of day.

## Context
Today customer messages go by email (Resend): a booking confirmation and a cancellation after the response, a manual "Email invoice", and a daily cron sending pickup, return, overdue and thank-you emails (`src/server/notifications.ts`, `src/server/reminders.ts`, `EmailLog` dedupe, D-200/D-339). The owner wants customer messages on WhatsApp (Meta Cloud API), carrying the bill PDF and exact amounts. The constraints are consent, no duplicates, no effect on checkout speed, and one calculation module for every amount. Staff emails (invite, reset, password changed, new sign-in, access request) stay as they are. The existing WhatsApp staff invite (D-320) also stays.

**Owner decisions taken in planning:**
1. Stay on Vercel Hobby. An **external scheduler** (cron-job.org) calls the new cron endpoints. The Vercel daily cron also runs both jobs, as a safety net.
2. The **thank-you email is removed completely**: template, cron code, `emailSender.reviewUrl` setting, samples, tests and docs. Nothing else changes.

**Verified against Meta docs (2026-12-04):**
- Latest Graph API version is **v27.0** (released 2026-11-04). We pin it in `WHATSAPP_GRAPH_API_VERSION`.
- Send: `POST /{v}/{phone-number-id}/messages` with `type: template`. A DOCUMENT header is sent as `{type:'header', parameters:[{type:'document', document:{id}}]}`. Send `to` as E.164 with `+`: without `+`, Meta prepends the business number's country code.
- Media: `POST /{phone-number-id}/media` (multipart: `file`, `type`, `messaging_product`). PDFs up to 100 MB. Media ids last 30 days.
- Templates: `POST /{waba}/message_templates`, category `UTILITY`, positional `{{n}}`, `example.body_text`. A DOCUMENT header needs a `header_handle` from the Resumable Upload API (`POST /{app-id}/uploads`, then `POST /upload:{id}`). Body limit is 1024 characters. Variables may not sit at the start or end (error 2388299), and no `# $ %` in parameters. Only `APPROVED` templates send. Status webhook is `message_template_status_update`. Language codes `en`, `en_US`, `hi`, `ml` and `ta` are valid.
- Webhooks:
  - GET echoes `hub.challenge` when `hub.verify_token` matches.
  - POST carries `X-Hub-Signature-256: sha256=…`, which we compute as HMAC-SHA256 of the raw body with the app secret.
  - Meta retries for up to 7 days, so duplicates happen and order is not guaranteed. `read` can arrive without `delivered`.
  - `statuses[]` carry `id, status (sent|delivered|read|failed|played), timestamp, recipient_id, errors[], pricing{pricing_model, type, category}, biz_opaque_callback_data`.
  - Inbound `messages[]` carry `from` (may be missing for username users), `id`, `type`, `text.body`, and `button.text` for quick replies.
- Pricing: per **delivered** message. Since 2026-10-01, utility templates are billable even inside the 24 h service window.
- Policy: opt-in must name the business and say the customer is opting in. Every opt-out request must be respected.
- Error codes:
  - Retryable: 130429, 131056, 131000, 131016, 2, 133004, 4, 80007, and HTTP 5xx.
  - Permanent: 131026 (marks the customer unreachable), 131050, 130403, 132000/1/5/7/12/15/16, 131008/9, 100, 131051, 131053.
  - Config alerts: 190, 10, 200, 368, 131031, 131042, 131048, 131064.
  - 131049: failed, no retry.
- **Not verified, to confirm in the staging allowlist test before go-live:**
  - `filename` on a template document header. We send without it, behind a flag, and turn it on if accepted.
  - `biz_opaque_callback_data` on template sends.
  - Exact limits on parameter values. Existing `clean()` already strips newlines and tabs and collapses runs of spaces. We also cap each value at 60 characters.

**Where the brief differs from this repo (the repo wins, recorded as decisions):**

| Brief says | Repo has, and we use |
|---|---|
| Puppeteer | `src/server/invoice-pdf.ts` (react-pdf engine, D-334) |
| `src/lib/env.ts` | `src/server/env.ts` |
| `settings:manage` | `settings:write` + `stepUp: true` |
| Numbers like `BV-261212-K4QF` | `TBV-/BK-/RCP-` numbering (D-18). Filenames: `Invoice-TBV-2026-000123.pdf`, `Receipt-…`, `Booking-…` |
| Retry on timeout | A **response** timeout is "outcome unknown". The message is held for 15 min waiting for a status webhook that echoes our id. If none arrives, it is marked failed ("may have been delivered; check before resending") and shown with Resend. We **never auto-retry** it, because "never twice" is non-negotiable. Connection errors before the request is sent, 5xx and rate limits do auto-retry. |
| Quiet hours apply to everything | Applied as written. Bills made after 21:00 go out at 09:00. |

## Architecture
```
POS checkout / payment / pickup / return / cancel / void  (route handler)
  └─ withTransaction: business write + enqueue(Notification{dedupeKey, status:queued, nextAttemptAt})
  └─ afterResponse(() => sendNow(ids))          ← response is never delayed (existing after() helper)
Hourly reminders cron ─ createDueReminders(now)   → enqueue (dedupe by key; skipped_* rows for no consent/phone)
5-min notifications cron ─ drainQueue(now)        → claim(findOneAndUpdate queued→sending, lockedUntil)
      worker.process(n): quiet hours? → re-check consent + booking state → buildParams (billing.ts)
        → [bill/final bill] render PDF (invoice-pdf.ts) → provider.uploadMedia → provider.sendTemplate
        → sent{providerMessageId, paramsSnapshot, amounts} | retry backoff | failed{code,title}
Meta → POST /api/webhooks/whatsapp (HMAC) → statuses (monotonic) · inbound STOP → opt-out + cancel queued · replies
Provider = ConsoleProvider (dev) | MetaCloudProvider (+ allowlist outside VERCEL_ENV=production)
```

## Implementation steps

### 1. Plan doc
Write `docs/whatsapp/plan.md`, a cleaned-up copy of this plan (the brief's Step 1).

### 2. `src/lib/billing.ts`: one module for every amount (pure, client-safe)
- `billing.ts` is a façade over the existing math: `invoiceTotals` (`src/lib/money.ts`), and `lateFeeFor`, `billableLateDays`, `suggestDepositRefund` and `settleReturn` (`src/lib/rental-fees.ts`). It adds no new arithmetic.
- `computeLateFee({ dueDate, returnedAt | asOf, rule: lateFeePerDay|rule, graceDays, timezone, lines? })` returns `{ daysLate, billableDays, perDay, fee }`. Days are counted with `toStoreDay()`/`diffDays` (`src/lib/dates.ts`).
- `computeBookingTotals({ booking, payments, returns, order?, settings, asOf })` returns subtotal, discount, tax, total, paid, balanceDue, depositHeld, lateDays, lateFeePerDay, lateFeesAccrued, damageCharges, depositToRefund, and totalDueNow.
  - `totalDueNow` is the balance plus late fees accrued on open lines up to `asOf`.
  - It is built from `rentalInvoice()` / `invoiceTotals` (`src/lib/invoice.ts`) plus `computeLateFee` on unreturned lines.
- `formatMoney(minor, settings)` (wraps `money.ts formatMoney`) and `formatDate(day|instant, settings)` (wraps `formatDayLabel`/`formatInstant`).
- Move the late-fee callers to `billing.ts`:
  - `reminders.ts` overdue sum
  - `booking-transitions.ts` `returnQuote`
  - `ReturnDialog.tsx`
  - `booking-money.ts`
  - The invoice and POS keep `invoiceTotals`, which `billing.ts` re-exports, so there is still one source.
- Tests in `src/lib/billing.test.ts`: on time, 1 day late, many days late, grace days, partial payments, refund, a store-timezone day boundary (23:30 vs 00:30 IST), and the percent rule. Add a parity test: billing totals equal `rentalInvoice` totals.

### 3. Provider layer (`src/server/notifications/`, server-only)
The brief says `src/lib/notifications/`. Templates and the type list go there (client-safe). Providers go server-side, because they read secrets.
- `provider.ts`: `MessagingProvider { sendTemplate(to, name, lang, components, {callbackRef}), uploadMedia(bytes, mime, filename) }`. Results are `{ ok, id } | { ok:false, retryable, unknownOutcome, code, title }`.
- `meta-provider.ts`:
  - Graph calls with an 8 s timeout and `Authorization: Bearer`.
  - Maps errors to retryable or permanent using the table above.
  - Never logs the token, the body or the full number.
  - Fills `biz_opaque_callback_data = notificationId`, behind the `WHATSAPP_CALLBACK_DATA` flag (default on).
- `console-provider.ts`: logs a masked preview (`maskPhone`, template, parameter names) through `log.ts`. Sends nothing.
- `index.ts`: `getProvider()`.
  - `NOTIFICATIONS_PROVIDER=meta|console`. Defaults to `console` outside production.
  - When `VERCEL_ENV !== 'production'`, any number not in `WHATSAPP_TEST_ALLOWLIST` becomes `skipped_not_allowed`. This fails safe on a non-Vercel host.
  - Tests use `setProvider()`.
- `src/server/whatsapp.ts` (staff invite) is refactored onto `MetaCloudProvider`. Its behaviour does not change.
- `src/lib/phone.ts`: `toE164(raw, defaultCountry)` using **libphonenumber-js** (new dependency, `/min` metadata), plus `last4`. The number is decrypted (`openField`) only inside the worker, at send time.

### 4. Templates
- `src/lib/notifications/templates.ts`: `NOTIFICATION_TEMPLATES`, keyed by type. Each entry has name, category `UTILITY`, header `DOCUMENT|NONE`, body per language (`en` ships), ordered params `{ key, sample }`, and a `build(ctx)`.
- The 8 templates use the brief's wording, tightened:
  - `bv_rental_bill`
  - `bv_sale_bill`
  - `bv_pickup_reminder`
  - `bv_return_reminder`
  - `bv_overdue_reminder`
  - `bv_payment_received`
  - `bv_return_completed`
  - `bv_booking_cancelled`
- Rules applied to every value:
  - No variable at the start or end.
  - No `# $ %` in any body text next to variables.
  - Values cleaned and capped at 60 characters.
  - Item lists summarised ("Ivory lace gown, Pearl tiara and 2 more").
  - Store name comes from settings.
- `templates.test.ts` checks every template: parameter count matches placeholders, nothing at the start or end, body ≤ 1024 characters, samples present, and the UTILITY wording has no promotion words.
- `docs/whatsapp/templates.md` holds the exact text and samples to submit.
- `scripts/whatsapp-templates.ts` (`npm run whatsapp:templates -- --dry-run|--submit|--status`):
  - Renders a sample PDF, gets a `header_handle` through the Resumable Upload API (needs `WHATSAPP_APP_ID`), and posts to `/{waba}/message_templates`.
  - `--status` lists `GET …/message_templates?fields=name,language,status,category`.
  - The doc also gives step-by-step manual instructions for WhatsApp Manager.

### 5. Outbox and pipeline
- **`src/models/Notification.ts`** holds the brief's fields plus:
  - `orderId`, `documentKind`, `mediaId`, `mediaUploadedAt`
  - `paramsSnapshot[{key, value}]` and `amounts` (minor units, for the timeline)
  - `phase: preparing|calling`, `pricing{category, type, model}`, `resendOf`, `language`
  - extra statuses: `skipped_not_allowed` and `skipped_disabled`
  - `emailFallback{status, at}`

  Indexes:
  - unique `dedupeKey`
  - `{status, nextAttemptAt}` (queue)
  - `{bookingId, createdAt:-1}`, `{customerId, createdAt:-1}`, `{orderId, createdAt:-1}`
  - unique sparse `providerMessageId`
  - `{createdAt:-1}` and `{type, createdAt}` (log and monthly counts)

  Add it to `scripts/db-indexes.ts` and to the DB validators where the existing pattern does that.
- **`src/models/WhatsAppInbound.ts`**:
  - Fields: `waMessageId` (unique), `customerId?`, `bookingId?`, `notificationId?` (from `context.id`), `type`, `textEnc` (encrypted, `customer:<id>:reply`), `optOut`, `receivedAt`, `seenAt?`.
  - TTL is set to the privacy retention.
- **`src/models/WhatsAppTemplate.ts`**: `{name, language, status, category, reason, updatedAt}`, written by the template-status webhook and shown in Settings.
- **`src/server/notifications/outbox.ts`**: `enqueue(input, {session})`.
  - Upsert by `dedupeKey` with `$setOnInsert`, so a duplicate is a no-op.
  - Returns ids for `afterResponse`.
  - Dedupe keys:
    - `bill:{orderId}`
    - `pickup:{bookingId}:{pickupDay}`
    - `return:{bookingId}:{dueDay}`
    - `overdue:{bookingId}:{storeDay}`
    - `payment:{paymentId}`
    - `returned:{bookingId}`
    - `cancelled:{bookingId}`
    - `resend:{originalId}:{idempotencyKey}`
    - `test:{uuid}`
- **Hooks inside the existing transactions** (`session` passed through):

  | Event | Code location | Enqueues |
  |---|---|---|
  | Checkout | `createOrder` (`src/server/checkout.ts`) | sale bill and/or rental bill. The bill document comes from `resolveDocument` kinds (receipt or booking slip at checkout). |
  | Payment | `addOrderPayment` (`src/server/orders.ts`) | payment received |
  | Pickup with payments | `pickupBooking` | payment received, per payment |
  | Return | `returnBooking`, final return only | return completed, with the `rental_invoice` final bill |
  | Cancel | `cancelBooking` | booking cancelled |
  | Void | `voidOrder` | booking cancelled, per cancelled booking |
  - Routes call `afterResponse(() => sendNow(ids))`. The old `sendBookingConfirmation` and `sendCancellationEmail` calls are removed.
- **`src/server/notifications/worker.ts`**:
  - **Claim:** `claimNext(now)` atomically sets `{status:'queued', nextAttemptAt ≤ now}` to `{status:'sending', lockedUntil: now+2m, phase:'preparing'}`. A stale `sending` row is reclaimed only if `phase:'preparing'`. A stale `calling` row goes through the unknown-outcome path.
  - **`process(n)`** does, in order:
    1. Checks quiet hours and reschedules to the window opening.
    2. Checks `settings.enabled`, otherwise `skipped_disabled`.
    3. Loads the customer, then checks consent (`skipped_no_consent`), phone or E.164 (`skipped_no_phone`), and unreachable status.
    4. Re-checks the booking state. Example: a return reminder for a returned booking is `cancelled`.
    5. Builds the params with `billing.ts` (amounts as of now).
    6. For bills: renders the PDF through the existing `invoice-pdf.ts`/`documents.ts` builders, uploads it (reusing `mediaId` if less than 29 days old), and sends.
    7. On success records `sent`, the snapshot and `sentAt`.
  - **Backoff:** 1, 5, 15 and 60 minutes, max 5 attempts.
  - **Failures:** a permanent error is `failed{code, title, plain}`. Error 131026 marks the customer `unreachable`. Config codes are logged as `whatsapp.config_error`, which drives an alert.
  - `drainQueue(now, {budgetMs: 50_000, max: 50})`.
- **Email fallback** (`settings.notifications.emailFallback`, off by default):
  - Applies when a notification ends `failed` or `skipped_no_consent/phone` and the customer has an email.
  - Sends the matching existing email template once, through `sendEmail` with dedupeKey `fallback:{notificationId}`. The bill uses the `invoice` link email.
  - The manual "Email" buttons and `POST /api/orders/[id]/email` stay, but only while fallback is on.

### 6. Scheduling
- `src/server/notifications/schedule.ts` holds pure functions, unit-tested:
  - `reminderTime(day, daysBefore, at, tz)`
  - `inQuietHours(at, quiet, tz)` and `nextOpen(at, quiet, tz)`, with quiet hours that wrap midnight
  - `overdueDueToday(daysLate, sentCount, cadence)`: daily for the first 7 days, then every 3 days, up to max 10
- `createDueReminders(now)` lives in the rewritten `src/server/reminders.ts`:
  - Pickup and return reminders: enqueued with `nextAttemptAt` set to the scheduled time, for the next 26 h.
  - Overdue: today's message, if the cadence says so. The amounts are recomputed at send time.
  - The batch is capped.
- Routes, both `auth:'cron'` (constant-time `safeEqual`, which already exists), GET and POST, idempotent:
  - `POST /api/cron/reminders`: hourly.
  - `POST /api/cron/notifications`: every 5 min.
- `/api/cron/daily`:
  - Keeps cleaning completion, the overbooking scan and the storage sweep.
  - Now also calls `createDueReminders` and `drainQueue`, as a safety net.
  - The email reminders and thank-yous are removed. `DailyResult` is updated.
- Heartbeat logs `cron.notifications` / `cron.reminders`. `monitoring.md` gets an alert if there is no run for 30 min.
- `docs/backend/deployment.md §5` gets the cron-job.org setup: URLs, the `Authorization: Bearer` header, schedules, and failure email.

### 7. Consent and customer data
- `Customer.notifications.whatsapp`:
  - Fields: `optIn`, `optInAt`, `optInSource (pos|admin|kiosk)`, `optInBy`, `optOutAt`, `optOutReason (customer_stop|staff|unreachable)`, `status (ok|unreachable)`, `language?`.
  - Also `phoneEnc` and `phoneIndex`, only when the WhatsApp number differs from the main phone.
  - Validator in `src/validators/customer.ts` (`whatsappConsentSchema`). The phone is validated with `toE164` and the store's default country.
- `POST /api/customers/[id]/whatsapp`: `{optIn, phone?, source}`, permission `customers:write`. Audited `customer.whatsapp.opt_in` / `opt_out`, without the number.
- The checkout payload gains `whatsapp?: {optIn, phone?}`. It is applied in the checkout transaction with source `pos`.
- `CustomerDTO` gains `whatsapp: {optIn, status, last4, since}`. The history comes from audit rows.

### 8. Webhook: `src/app/api/webhooks/whatsapp/route.ts`
- `apiRoute` gains `auth:'webhook'`:
  - Reads the raw text first, then verifies `X-Hub-Signature-256` with HMAC-SHA256 (`WHATSAPP_APP_SECRET`) and `timingSafeEqual`, before parsing.
  - It is skipped by the origin check, like cron.
  - The actor is a new `{type:'webhook'}` principal with only the `webhooks:whatsapp` permission.
- GET handshake: `auth:'public'`, permission `public`. `safeEqual(hub.verify_token, WHATSAPP_WEBHOOK_VERIFY_TOKEN)`, then return `hub.challenge` as `text/plain`, otherwise 403.
- POST processing is small, indexed updates done inline, then 200:
  - **Statuses** are matched by `providerMessageId`. A status that only carries `biz_opaque_callback_data` adopts the id for an unknown-outcome row.
    - Updates only move up the rank `sent < delivered < read`; `played` counts as read.
    - `failed` applies only from `sending|sent`.
    - Records `deliveredAt`, `readAt`, `failedAt`, `errors[0]{code,title}` and `pricing`.
  - **Inbound:**
    - An opt-out word (settings list, default `STOP`, `UNSUBSCRIBE`; trimmed, case-insensitive) opts the customer out.
    - The customer is matched by `context.id`, then by `phoneIndex`/`whatsapp.phoneIndex`.
    - An opt-out sets every `queued` notification for that customer to `cancelled`, audited as system.
    - Other text is stored encrypted as a reply, deduplicated by `waMessageId`.
  - **`message_template_status_update`** upserts `WhatsAppTemplate`.
- Rate limit by IP. Max body 1 MB.

### 9. Settings, permissions, UI
- **Settings:** `StoreSettings.notifications` (model, validator, defaults in `src/server/settings.ts`):
  - `whatsapp{enabled:false, defaultCountry:'IN', languages:['en'], defaultLanguage:'en'}`
  - `pickupReminder{daysBefore:1, at:'10:00'}` and `returnReminder{daysBefore:1, at:'10:00'}`
  - `overdue{dailyFor:7, thenEvery:3, max:10}`
  - `quietHours{start:'21:00', end:'09:00'}`
  - `supportPhone`, `templateNames{type→name}`, `optOutWords`, `emailFallback:false`
- **Permissions** (`src/lib/auth/permissions.ts`):
  - `notifications:read` and `notifications:resend` for staff and admin.
  - `notifications:test` for admin.
  - `webhooks:whatsapp` for the webhook principal.
- **Endpoints:**
  - `GET /api/notifications` (paged filters: status, type, booking, customer, order, from/to)
  - `GET /api/notifications/stats?month=` (counts by type and status, billable count)
  - `POST /api/notifications/[id]/resend` (idempotent; 409 if a resend is already queued)
  - `POST /api/notifications/test` (admin, stepUp; sends to the admin's own `User.phone`, rate-limited)
- **Services:** `src/services/notifications.ts`, plus `customers.setWhatsApp`, registered in `api`.
- **Settings UI:** new tab `WhatsAppTab.tsx` in `src/app/(admin)/admin/settings/`. It follows the 4-edit tab recipe, with step-up through the existing `http.ts` handler. It shows the template status table and a "Send test message to my number" button.
- **POS checkout:**
  - `CustomerPanel` and `CustomerQuickAdd` get the checkbox "Send bill and reminders on WhatsApp", with an editable number. The default is the customer's phone, masked until edited.
  - `CheckoutPanel` includes `whatsapp` in the payload.
- **POS confirmation** (`src/components/pos/Confirmation.tsx`):
  - "Bill sent on WhatsApp to number ending 1234" with a live status: `useQuery` refreshes every 3 s until a terminal state.
  - `aria-live`, a Resend button, and Print kept as the fallback.
  - The Email button shows only when fallback is on.
- **Booking detail:** a `NotificationsCard.tsx` under History in `BookingDetail.tsx`. It shows the timeline (type, status, time, the amounts sent, a failure reason in plain words, Resend) and a "Customer replied" badge with the reply text.
- **Customer profile:** a WhatsApp row in `ContactCard` (`ProfileCards.tsx`) showing consent status and history, and an opt-in/opt-out toggle with number.
- **Admin:**
  - A "Messages that failed" card on `Dashboard.tsx`.
  - `/admin/notifications`: a list with filters (pattern: `CustomersList.tsx`), monthly counts by type, `loading.tsx`, a nav entry in `src/components/shells/nav.ts`, and a `prefetch.ts` route.
  - `BookingHistory.tsx` describes the new audit actions.
- **Removed customer email:**
  - Sends from `notifications.ts` (booking confirmation and cancellation become WhatsApp).
  - Email reminders in `reminders.ts`.
  - The `EmailTemplatesTab` customer rows get a note: "used only as fallback".
  - Staff templates and their code are untouched.
- **Thank-you removal:**
  - `thankYou` and its `TEMPLATES` / `EmailData` entries in `src/lib/email/templates.ts`
  - the sample in `samples.ts`
  - 2 tests in `email.test.ts`
  - the `email-templates.ts` row
  - `SCHEDULED_EMAIL_KINDS`
  - `saleThankYous` and the thank-you branch in `reminders.ts`
  - `emailSender.reviewUrl` in the model, validator, defaults, `EmailTemplatesTab`, `EmailPreview` and `notifications.ts`
  - the `b7-documents.server-test.ts` expectations
  - docs: `email.md`, `data-model.md`, DECISIONS (D-202 marked superseded)

### 10. Security and config
- Add to `src/server/env.ts` and `.env.example`:
  - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_ID`
  - `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (≥ 32 chars)
  - `WHATSAPP_GRAPH_API_VERSION` (default `v27.0`; replaces `WHATSAPP_API_VERSION`)
  - `NOTIFICATIONS_PROVIDER`, `WHATSAPP_TEST_ALLOWLIST`, `VERCEL_ENV`
- In production with provider `meta`, the token, phone id, app secret and verify token are required.
- Logging:
  - New `LogEvent`s: `whatsapp.sent`, `whatsapp.retry`, `whatsapp.config_error`, `webhook.invalid_signature`, `cron.notifications`.
  - Numbers are only ever `last4`. `scrubText` is already in place.
- Audit actions:
  - `notification.bill_sent`
  - `notification.resend`
  - `notification.test`
  - `customer.whatsapp.opt_in` / `opt_out`
  - `settings.update` (already exists)
- PDFs go by media upload, never by link. If links are ever used, they must be the existing signed `/api/documents/[token]`, shortened to 1 h.
- Update `security.md` (webhook auth, CSRF exemption) and `asvs-review.md`.

### 11. Cost control
- Monthly counts by type and billable come from `pricing` in status webhooks. They are shown on `/admin/notifications`.
- Reminder cadence and max are in settings.
- Templates are UTILITY only. There is no marketing path.

### 12. Tests
**Unit:**
- `billing.test.ts`
- `templates.test.ts`
- `schedule.test.ts` (store timezone, quiet-hours wrap, overdue cadence)
- `phone.test.ts`
- `meta-provider` error mapping (fake `fetch`)
- the HMAC verifier

**Server** (`src/server/notifications.server-test.ts`, in-memory replica set, `useTestSessions`, fake provider):
- The bill params equal the `rentalInvoice` amounts for the same booking.
- No duplicates:
  - two `drainQueue` calls in parallel
  - reminders cron run twice
  - a timeout leads to unknown outcome and no resend, and a webhook echo adopts the id
  - double-click Resend gives an idempotent replay and a 409
- Consent: no consent means `skipped_no_consent`. STOP gives opt-out and cancels queued messages.
- Overdue stops on return. Quiet hours are respected.
- Webhook: a bad signature gives 401, and statuses never go backwards.
- Checkout with the provider throwing: 201 fast, the message stays queued and is sent after recovery.
- Permissions: the route matrix is regenerated (`UPDATE_ROUTE_MATRIX=1 npm run test:server`, diff reviewed).

**Existing suites:** `b5`, `b7` and `b8` are updated for the removed emails and thank-you.

**e2e:** the `sale-checkout` / `rental-checkout` flows check the WhatsApp status line with the console provider.

### 13. Docs and report
- `docs/whatsapp/setup-guide.md`, written for a beginner:
  - Meta Business verification
  - WhatsApp Business Account and phone number
  - system user and permanent token (`whatsapp_business_messaging`, `whatsapp_business_management`)
  - webhook URL and verify token, subscribed to `messages` and `message_template_status_update`
  - template submission and approval
  - allowlist test
  - cron-job.org setup
- Update:
  - `docs/backend/{api-contract,permissions,data-model,email,deployment,monitoring,security,go-live}.md`
  - `docs/DECISIONS.md`, adding D-382 onward with full rows in the archive
  - `docs/PROGRESS.md`, adding a "WhatsApp" phase row and open items, plus the archive log

## Verification
1. `npm run typecheck && npm run lint && npm test && npm run test:server`. Regenerate the route matrix and review its diff.
2. `npm run e2e`, on a real backend with the console provider.
3. Run manually in dev (`npm run dev`, `NOTIFICATIONS_PROVIDER=console`):
   1. POS checkout with consent shows the masked console log and the confirmation status.
   2. `curl -X POST -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/reminders`, then the same for `/api/cron/notifications`.
   3. Post a signed sample webhook with a script and check the status moves on the booking timeline.
4. In staging, with the allowlist and Meta test number:
   1. `npm run whatsapp:templates -- --submit`, then wait for approval.
   2. Send the test message, and check whether the document `filename` and `biz_opaque_callback_data` are accepted.
   3. Run a real checkout to an allowlisted phone.
