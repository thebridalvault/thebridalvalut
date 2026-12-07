# Monitoring and alerts (B8)

What the server logs, which lines the alerts count, and what to set up on Vercel so someone hears about it. Code: `src/server/log.ts` (logger), `src/server/api-route.ts` (one line per request), `src/server/db.ts` (slow queries), `src/app/api/cron/daily/route.ts` (job outcome, double-booking scan). Decisions D-348, D-349.

## 1. Log format

One JSON object per line on stdout (info) or stderr (warn, error). Vercel collects both as runtime logs.

```json
{"ts":"2026-11-19T11:15:02.114Z","level":"info","event":"http.request","requestId":"bom1::iad1::abc12-1732000000000-0f1e2d","method":"POST","route":"/api/orders/[id]/payments","status":201,"ms":184,"actorType":"user","actorId":"66010000000000000000000a"}
```

| Field | Always | Meaning |
|---|---|---|
| `ts` | ✓ | ISO time, UTC (server clock, NTP-synced by the platform) |
| `level` | ✓ | `info`, `warn` or `error` |
| `event` | ✓ | One of the events in §2. Alerts match on it |
| `requestId` | in a request | Vercel's `x-vercel-id` when it has a safe shape (`[A-Za-z0-9:_-]{1,128}`), else a random UUID. The same value is in the `x-request-id` response header and in every audit row of that request, so support can quote it |
| others | per event | §2 |

**Never in a log line:** request or response bodies, query strings, cookies, tokens, passwords, codes, PINs, names, emails, phone numbers, addresses or IPs. How that holds:
- **Routes are logged as declared** (`/api/invites/[token]`, not the token). Before B8 the raw path was logged, which put invite, reset, document and wishlist tokens into the logs.
- **Every field goes through the audit redactor** (`redact()`: personal and secret-looking keys become `[redacted]`).
- **Every string is scrubbed** (`scrubText()`): anything shaped like an email becomes `[email]`, a phone number `[number]`, and a 32+ character token `[token]`.
- **Error messages from providers** (Resend, WhatsApp) are scrubbed before they are logged or stored.
- **Ids only:** actors and records appear as internal ObjectIds. The audit log (`GET /api/audit`, Admin) maps an id to a person.
- **Lint enforces it:** `no-console` in `src/server/**` and `src/app/api/**` (except the dev routes), so nothing bypasses the logger.

Tests: `src/server/b8-security.server-test.ts` › "logs" (no token from a path, no email or password from a failed sign-in, no phone, email or address from a customer save, search or contact view, forged request ids replaced).

## 2. Events

| Event | Level | Fields | Written by |
|---|---|---|---|
| `http.request` | info (error when status ≥ 500) | `method, route, status, code?, ms, actorType, actorId?` | every `apiRoute` call |
| `http.error` | error | `error` (name: message, scrubbed), `stack?` | an unexpected exception or the database being unreachable |
| `auth.login_failed` | warn | `outcome` (`failure` / `denied`), `reason` (`wrong_password`, `unknown_email`, `no_password`, `locked`, `status_<x>`, `email_rate_limited`, `ip_rate_limited`), `userId?` | `src/server/login.ts` |
| `auth.account_locked` | warn | `userId` | the 10th wrong password in a row (30-minute lock) |
| `authz.denied` | warn | `permission, method, route, actorType, actorRole?` | a signed-in user or a kiosk refused a permission (403); also an `access.denied` audit row |
| `db.slow_query` | warn | `command, collection?, ms, failed, requestId` | any database command ≥ `SLOW_QUERY_MS` (default 500 ms). Only the command name is read, never its filter or documents |
| `db.privileged_user` | error | `authenticated, roles` | production refused to serve: the app's database user is privileged or unauthenticated (§3 of database-hardening.md) |
| `db.shared_tier` | warn | `purpose` | production connected with `MONGODB_SHARED_TIER=true` (SCRAM-SHA-1 allowed, readWrite user, D-380); expected until the move to a dedicated cluster |
| `cron.completed` | info | `job, ms, ran, reason?, duplicate, noAddress, failed, completed, overbooked` | each `/api/cron/daily` run |
| `cron.failed` | error | `job, ms, error` | the daily job threw (the request also answers 500) |
| `booking.overbooked` | error | `productId, sku, day, blocked, stockQty, bookings` | the daily double-booking scan found a product booked beyond its stock (runbooks.md §4) |
| `audit.write_failed` | error | `action, error` | a best-effort audit row couldn't be written |
| `pii.decrypt_failed` | error | `entity, customerId \| wishlistId, field?` | a sealed value didn't open: wrong or missing key version (key-rotation.md) |
| `email.failed`, `whatsapp.failed` | error | `kind, error` (scrubbed) | the provider refused or timed out |
| `whatsapp.sent`, `whatsapp.retry` | info / warn | `id, type, template, attempt, code` | a customer WhatsApp message went out, or will be retried (docs/whatsapp) |
| `whatsapp.config_error` | error | `id, type, code, title`, or `template, event` | Meta refused for a reason the business must fix (token, policy, billing, a template paused or rejected) |
| `whatsapp.preview` | info | `template, toLast4, values` | the console provider (development, staging without Meta) |
| `webhook.invalid_signature` | warn | `configured` | a POST to `/api/webhooks/whatsapp` without Meta's valid signature |
| `storage.delete_failed` | error | `kind, customerId` | an ID-proof file couldn't be deleted (orphan to clean up) |
| `breach_check.skipped` | warn | `error` | Have I Been Pwned unreachable; the check fails open |
| `auth.error`, `auth.warn`, `signin_device.failed` | error / warn | `error` or `code` | Auth.js internals; new-device note |

## 3. Alerts

The app doesn't send alerts itself: Vercel forwards the logs (a **Log Drain**, Pro plan) to a log tool that evaluates the rules below. Any tool that can count JSON fields over a window works (Better Stack, Axiom, Datadog, Grafana Loki). **Page** means phone or SMS to the owner and the developer on call; **warn** means email or chat during the day. Thresholds are starting points: tune them after two weeks of real traffic and note changes here.

| # | Alert | Rule | Severity | First step |
|---|---|---|---|---|
| A1 | Login-failure spike | `event = auth.login_failed`: ≥ 20 in 15 min → warn; ≥ 100 in 15 min, or ≥ 20 with one `userId` → page | warn / page | runbooks.md §1 (is someone guessing a staff password?) |
| A2 | Account locked | `event = auth.account_locked`: any → warn; ≥ 3 different `userId` in 1 h → page | warn / page | Call the staff member; runbooks.md §1 |
| A3 | Authorization denials | `event = authz.denied`: ≥ 10 in 10 min for one `actorId` → warn; ≥ 50 in 10 min in all → page | warn / page | Who and which permission: `GET /api/audit?action=access.denied`. A Staff account probing Admin routes is runbooks.md §1 |
| A4 | 5xx rate | `event = http.request AND status ≥ 500` over all `http.request`: > 2 % over 5 min with ≥ 20 requests → page; any `db.privileged_user` → page | page | Vercel deployment and Atlas status; `http.error` lines with the same `requestId` |
| A5 | Slow queries | `event = db.slow_query`: ≥ 10 in 10 min → warn; any with `ms ≥ 5000` → warn. Also p95 of `http.request.ms` > 2000 for 10 min → warn | warn | Atlas Performance Advisor for the `collection`; missing index (`npm run db:indexes -- --dry-run`) |
| A6 | Failed cron run | any `event = cron.failed` → page. Heartbeat: no `cron.completed` with `ran = true` in 26 h → page. `cron.completed` with `failed > 0` → warn (emails not sent) | page / warn | Re-run: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/daily` (safe: never sends twice) |
| A7 | Double-booking | any `event = booking.overbooked` → page at once | page | runbooks.md §4 |
| A8 | Data access volume (ASVS 8.1.4) | `event = http.request AND route = /api/customers/[id]/contact`: > 60 in 1 h for one `actorId` → warn; `code = RATE_LIMITED` ≥ 30 in 15 min → warn | warn | Is someone copying customer contact details? `GET /api/audit?action=customer.contact.view` |
| A9 | Encrypted data unreadable | any `event = pii.decrypt_failed` → page | page | Key configuration (key-rotation.md §2 rollback) |
| A10 | Audit trail gap | any `event = audit.write_failed` → warn | warn | Atlas health; the request id says which action went unrecorded |
| A11 | Uptime | An external monitor `GET https://<app>/api/health` every 60 s from 2 regions; 3 failures in a row → page. Expect `200 {"ok":true,"time":…}` | page | Vercel status; Atlas status; A4 |
| A12 | WhatsApp jobs stopped | Heartbeat: no `cron.completed` with `job = notifications` in 30 min → warn. No `job = reminders` in 3 h → warn (the daily run still catches up once a day) | warn | cron-job.org job history (deployment.md §5); re-run by hand with the cron secret |
| A13 | WhatsApp needs the business | any `event = whatsapp.config_error` → page | page | The `code`: 190/10/200 token (key-rotation.md), 131042 billing, 368/131031 account restricted, 132001/132015/132016 template (Settings › WhatsApp, docs/whatsapp/templates.md) |
| A14 | WhatsApp failures | `event = whatsapp.failed`: ≥ 5 in 1 h → warn. `event = webhook.invalid_signature`: ≥ 20 in 15 min → warn | warn | Admin › Messages › Failed shows each reason. Many bad signatures: a wrong `WHATSAPP_APP_SECRET`, or someone probing the webhook |

## 4. Health check

`GET /api/health` (public): pings the primary and answers `200 { ok: true, time }`, or `503 SERVICE_UNAVAILABLE` when the database is unreachable. It never reveals a version, build id, region, dependency or stack. There is no `x-powered-by` header (`poweredByHeader: false`), and like every API answer it carries `cache-control: no-store` and `content-disposition: attachment`. Tested in b8-security › "health check".

## 5. Setting it up (go-live)

1. **Log drain.** Vercel › Project › Settings › Log Drains, to the chosen tool, JSON format, production environment, sources `lambda` (functions) and `edge`. Retain ≥ 90 days: logs hold no personal data, so long retention costs nothing in privacy.
2. **Alert rules.** Create A1–A10 in the log tool and A11 as an uptime check. Send a test alert of each severity to the on-call phone and email.
3. **Ownership.** Name the on-call people (owner + developer). Page alerts call both until one acknowledges.
4. **Prove the alerts fire.** Three checks on production:
   - five wrong passwords on a test account trigger A1's warn level if the threshold is set temporarily low;
   - a Staff call to `/api/reports/revenue` triggers A3;
   - stopping the cron schedule for a day triggers A6's heartbeat. Restore the schedule afterwards.
5. **Slow-query threshold.** `SLOW_QUERY_MS` defaults to 500; set it in Vercel to tune it.

Until step 1 is done, Vercel keeps runtime logs for a short time only, and none of A1–A10 fires.
