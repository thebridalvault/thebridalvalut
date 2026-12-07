# Email: sending, templates and DNS (B7)

Everything the store emails goes through Resend (D-240) from `no-reply@EMAIL_FROM_DOMAIN`, with the store's name as the sender and replies going to the store's own address (Settings › Email).

**Customer messages are WhatsApp now (D-382, docs/whatsapp).** The customer emails below go only as the fallback in Settings › WhatsApp, which is off by default. **Staff emails are unchanged.**

Code:

- `src/server/email.ts`: sending and once-only claims.
- `src/server/notifications.ts`: the fallback customer emails and the staff alerts.
- `src/server/notifications/email-fallback.ts`: which email stands in for which WhatsApp message.
- `src/lib/email/templates.ts`: the bodies. Previews are at `/admin/settings/emails/[template]`.

## 1. Templates and when they go

| Template | Trigger | Once per | Code |
|---|---|---|---|
| `booking-confirmation` | Fallback for the WhatsApp rental bill | WhatsApp message | `emailFallback` → `sendBookingConfirmation` |
| `pickup-reminder`, `return-reminder`, `overdue-notice` | Fallback for the WhatsApp reminders | WhatsApp message | `emailFallback` → `sendReminderEmail` |
| `invoice` | Fallback for the sale bill, payment received and return completed messages, as a **link** to the PDF. Also when staff email a document by hand while the fallback is on. | WhatsApp message | `emailDocumentFallback`, `POST /api/orders/[id]/email` |
| `booking-cancellation` | Fallback for the WhatsApp cancellation | WhatsApp message | `emailFallback` → `sendCancellationEmail` |
| `staff-invite`, `password-reset`, `password-changed` | B2 account flows | — | `src/server/account.ts`, `users.ts` |
| `new-sign-in` | A sign-in from a browser and system the account hasn't used before (not the first sign-in) | — | `noteSignInDevice` in `login.ts` (D-340) |
| `access-request` | Someone asks for an account | — | `account.ts` |

**When the fallback sends.** A fallback email goes when a WhatsApp message ends in one of these states and the customer has an email on file:

- `failed`
- `skipped_no_consent`
- `skipped_no_phone`
- `skipped_disabled`

It is keyed `fallback:<notificationId>`.

**What is skipped.** Erased and merged customers get no email. Customer addresses are decrypted only to send; `EmailLog` stores a keyed hash of the recipient, and audit rows never hold an address.

**Manual emails.** With the fallback off, `POST /api/orders/[id]/email` answers `409 INVALID_TRANSITION`, and the POS and invoice page hide their Email buttons.

The thank-you and review-request email was removed, along with its `emailSender.reviewUrl` setting (owner, D-383). It isn't transactional, so it can't be a WhatsApp utility message either.

**Never twice (D-339).** A once-only email works like this:

- It first inserts its `EmailLog` row (unique `dedupeKey`, status `queued`), and only the caller that wins the insert sends.
- The same key goes to Resend as `Idempotency-Key`.
- A failed send is retried up to 3 attempts.
- A row left `queued` by a crash is not retried, because sending late is better than sending twice.

**Documents by link (D-335).**

- The emailed PDF is a private copy, `documents/sent/<orderId>-<random>.pdf`. The daily cron deletes `documents/sent/` copies after 8 days, one day past the link (D-378).
- The email holds `APP_URL/api/documents/<token>`: a signed token, valid for 7 days, that names that one file.
- Each open redirects to a fresh 5-minute signed URL.
- Contact details on the PDF are masked.

## 2. The daily job

**Call and auth.** `GET` or `POST /api/cron/daily` with `Authorization: Bearer ${CRON_SECRET}`, compared in constant time. Anything else is `401`.

**Schedule.** `vercel.json` schedules it once a day at 04:00 UTC (`0 4 * * *`, D-367).

**What it does:**

1. Once per store day, from 09:00 store time (`Counter cron:daily:<day>`), it completes bookings whose cleaning days have ended (T7a).
2. On every run, it also creates the WhatsApp reminders and sends what is due. This is a safety net for the external scheduler; both steps are idempotent.

The reminders and the outbox have their own routes, `/api/cron/reminders` (hourly) and `/api/cron/notifications` (every 5 minutes), called by the external scheduler (deployment.md §5, D-384).

**The answer:** `{ ran, reason?, today, completed, reminders, queue }`.

**Manual run:** `curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<APP_URL>/api/cron/daily`.

## 3. DNS for the sending domain

Use a subdomain for mail (for example `mail.thebridalvault.in`) and set `EMAIL_FROM_DOMAIN` to it, so the store's own mailbox (Google Workspace, Zoho…) keeps its SPF and DMARC untouched. In Resend: **Domains › Add domain**, region closest to the store, then add the records it shows. They look like this (copy the exact values from Resend; the DKIM key is unique per domain):

| Purpose | Type | Name (host) | Value | Notes |
|---|---|---|---|---|
| DKIM | TXT | `resend._domainkey.mail` | `p=MIGfMA0GCSqGSIb3DQEB…` (from Resend) | Signs every message. |
| SPF (bounce domain) | MX | `send.mail` | `feedback-smtp.<region>.amazonses.com`, priority 10 | Resend's return path. |
| SPF (bounce domain) | TXT | `send.mail` | `v=spf1 include:amazonses.com ~all` | Only one SPF record per name. |
| DMARC | TXT | `_dmarc.mail` | `v=DMARC1; p=none; rua=mailto:dmarc@thebridalvault.in; adkim=s; aspf=r` | Start with `p=none`, read the reports for 2–4 weeks, then `p=quarantine`, later `p=reject`. |

Checks before go-live:
1. Resend shows the domain **Verified** (DKIM and SPF green).
2. Send a test from Settings › Email templates to a Gmail and an Outlook address; in "Show original" both say `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.
3. `RESEND_API_KEY` (a sending-only key for this domain) and `EMAIL_FROM_DOMAIN` are set in Vercel (both are required in production; `env.ts` refuses to start without them).
4. `CRON_SECRET` (≥ 32 characters, `openssl rand -base64 32`) is set; Vercel sends it automatically to cron paths.

## 4. Local development

Without `RESEND_API_KEY` in development, emails are written to `.data/outbox/` (an `.html` and a `.json` with to, subject and text per email; git-ignored, D-341). Production never uses the outbox. Tests install their own transport (`setEmailTransport`).
