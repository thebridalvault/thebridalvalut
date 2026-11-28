# Email: sending, templates, reminders and DNS (B7)

Everything the store sends goes through Resend (D-240) from `no-reply@EMAIL_FROM_DOMAIN`, with the store's name as the sender and replies going to the store's own address (Settings › Email). Code: `src/server/email.ts` (sending, once-only claims), `src/server/notifications.ts` (event emails), `src/server/reminders.ts` (the daily job), `src/lib/email/templates.ts` (bodies; previews at `/admin/settings/emails/[template]`).

## 1. Templates and when they go

| Template | Trigger | Once per | Code |
|---|---|---|---|
| `booking-confirmation` | After a checkout that makes a booking, if the customer has an email | booking | `POST /api/orders` → `sendBookingConfirmation` |
| `pickup-reminder` | Daily job: reserved bookings whose first pickup is tomorrow or the day after | booking | `runDaily` |
| `return-reminder` | Daily job: items out and due back tomorrow (or today, if a run was missed) | booking | `runDaily` |
| `overdue-notice` | Daily job: items still out after their return date (late fee so far, by the store's rule) | booking | `runDaily` |
| `thank-you` | Daily job: rentals all back in the last 7 days, and sales from the last 7 days (not today) | booking or sale | `runDaily` |
| `invoice` | Staff email a document (POS confirmation, booking invoice page): a **link** to the PDF, never an attachment | — | `POST /api/orders/[id]/email` |
| `booking-cancellation` | After a cancellation, with any refunds | booking | `POST /api/bookings/[id]/cancel` |
| `staff-invite`, `password-reset`, `password-changed` | B2 account flows | — | `src/server/account.ts`, `users.ts` |
| `new-sign-in` | A sign-in from a browser + system the account hasn't used before (not the first sign-in) | — | `noteSignInDevice` in `login.ts` (D-340) |

Customers without an email on file, and erased or merged records, are skipped. Customer addresses are decrypted only to send; `EmailLog` stores a keyed hash of the recipient, and audit rows never hold an address.

**Never twice (D-339).** A once-only email first inserts its `EmailLog` row (`dedupeKey` = `<kind>:<id>`, status `queued`, unique index) and only the caller that wins the insert sends. The same key goes to Resend as `Idempotency-Key`. A failed send is retried by the next run (up to 3 attempts); a row left `queued` by a crash is not retried, because sending late is better than sending twice.

**Documents by link (D-335).** The emailed PDF is a private copy (`documents/sent/<orderId>-<random>.pdf`; the daily cron deletes `documents/sent/` copies after 8 days, one day past the link, D-378); the email holds `APP_URL/api/documents/<token>`, a signed token valid for 7 days that names that one file. Each open redirects to a fresh 5-minute signed URL. Contact details on the PDF are masked.

## 2. The daily job

`GET` or `POST /api/cron/daily` with `Authorization: Bearer ${CRON_SECRET}` (compared in constant time; anything else is `401`). `vercel.json` schedules it once a day at 04:00 UTC (`0 4 * * *`, D-367): 09:30 in India, or any time up to 10:29 on the Vercel Hobby plan, which fires within the hour. A store in another timezone must move the UTC time so the call lands at or after 09:00 local, or the guard skips every run. The job acts once per store day, from 09:00 store time (`Counter cron:daily:<day>`), so an early or repeated call does nothing; a missed day is caught up by the next run (return reminders also cover items due today, thank-yous reach back 7 days). It first completes bookings whose cleaning days have ended (T7a). The answer is `{ ran, reason?, today, sent: { [template]: n }, duplicate, noAddress, failed, completed }`.

Manual run: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<APP_URL>/api/cron/daily`. A second run the same day answers `{ ran: false, reason: 'already_ran' }`; nothing is sent twice even if it runs.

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
2. Send a test from Settings › Emails to a Gmail and an Outlook address; in "Show original" both say `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.
3. `RESEND_API_KEY` (a sending-only key for this domain) and `EMAIL_FROM_DOMAIN` are set in Vercel (both are required in production; `env.ts` refuses to start without them).
4. `CRON_SECRET` (≥ 32 characters, `openssl rand -base64 32`) is set; Vercel sends it automatically to cron paths.

## 4. Local development

Without `RESEND_API_KEY` in development, emails are written to `.data/outbox/` (an `.html` and a `.json` with to, subject and text per email; git-ignored, D-341). Production never uses the outbox. Tests install their own transport (`setEmailTransport`).
