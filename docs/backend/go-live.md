# Go-live checklist

The last gate before the store uses The Bridal Vault (go-live phase, D-369–D-377). Each row says who does it, how it's proved, and where the evidence goes. Steps that already live in another runbook link to it instead of repeating it. Configuration is in [deployment.md](deployment.md).

**The release is declared only when every row is ticked.** `docs/PROGRESS.md` then moves the Go-live phase from "release candidate" to "released".

Who: **Dev** = developer, **Owner** = store owner (holds the Vercel, Atlas, AWS, DNS and Resend accounts).

## 1. Code and CI (done in the repository)

| # | Step | Who | How it's proved | Result |
|---|---|---|---|---|
| C1 | No mocks: every service calls the real API; mock services, mock auth, the dev wishlist store and the API-mode switches are deleted | Dev | `src/services/mock` gone; CI "No mocks" grep; `b8-security` "no mocks ship" test | ✅ 2026-11-23 |
| C2 | One API client: 401 session-expired, 403 permission message on writes, 409 conflict with Reload, 400/422 field errors, 429 wait and retry, Idempotency-Key on checkout | Dev | `src/services/http.test.ts` (9 cases) | ✅ 2026-11-23 |
| C3 | Seed refuses production (NODE_ENV/VERCEL_ENV, `bridal_vault`, production-looking names, production users) | Dev | `scripts/seed/guard.test.ts`; manual refusals in §4 | ✅ 2026-11-23 |
| C4 | Playwright green against the real backend: setup + first admin, invite + first staff sign-in, admin sign-in + step-up, rental and sale checkout, double booking refused, late return with fee and deposit refund, kiosk wishlist at the POS, invoice PDF, staff disabled mid-session | Dev | `npm run e2e` (§4) | ✅ 2026-11-23 |
| C5 | Release audit green against the real backend (axe, screen states, motion, responsive, screen reader) | Dev | `npm run audit` (§4) | ✅ 2026-11-23 |
| C6 | typecheck, lint, contrast, unit, server (incl. the route matrix), build | Dev | §4 | ✅ 2026-11-23 |
| C7 | All CI jobs green on GitHub (`verify`, `e2e`, `security` incl. gitleaks and Semgrep) on the release commit | Dev | the Actions run link | ☐ first run on GitHub |
| C8 | `main` protected: PR + green CI + one review; `production` GitHub Environment with the owner as required reviewer | Owner | GitHub › Settings › Branches / Environments | ☐ |

## 2. Accounts and configuration (owner, with the developer)

| # | Step | Who | How it's proved | Done (date, who) |
|---|---|---|---|---|
| O1 | Atlas per [database-hardening.md §9](database-hardening.md#9-checklist), all 12 rows: dedicated M10+ cluster, auditing, **network access** (no `0.0.0.0/0`), **users** `bv_app`/`bv_migrate`/`bv_reports`, TLS, **backups** (continuous, 7-day PITR), compliance policy | Owner + Dev | that table ticked | |
| O2 | **Restore drill** on Atlas (point-in-time into `tbv-drill`), RPO/RTO logged in [database-hardening.md §6](database-hardening.md#drill-log) | Owner + Dev | drill log row | |
| O3 | **`DATA_ENCRYPTION_KEY` and `HASH_PEPPER` backed up separately** from Vercel and the database: password manager + sealed offline copy ([database-hardening.md §7](database-hardening.md)); a second person can find them | Owner | the owner confirms where both copies are | |
| O4 | Vercel project per [deployment.md §3](deployment.md#3-vercel-project): region `bom1`, every production variable of §2 (Sensitive), `TRUST_PROXY=true`, Preview limited to `staging`, Deployment Protection on Preview | Owner + Dev | `vercel env ls production` shows every name; the app starts (no `server environment is invalid` log) | |
| O5 | Cloudinary per [deployment.md §6](deployment.md#6-object-storage-cloudinary): its own product environment for staging and production, **no unsigned upload presets**, **Strict transformations on**, `CLOUDINARY_*` set (secret Sensitive), malware-detection add-on on `id-proofs/` if the plan offers one (D-378) | Owner + Dev | screenshot of Upload presets and Security settings; on staging, an upload of a product photo and an ID proof, the ID proof's link stops working after 5 minutes, and the cron log shows the sweep | |
| O6 | **Email domain verified** ([email.md §3](email.md#3-dns-for-the-sending-domain), [deployment.md §8](deployment.md#8-email-domain)): Resend "Verified"; test email to Gmail and Outlook shows SPF, DKIM and DMARC pass | Owner | screenshot of "Show original" | |
| O7 | DNS review: every record of the domain listed; no CNAME to an unused service (ASVS 10.3.3) | Owner | the list, attached to this row | |
| O8 | **Cron**: `CRON_SECRET` set; Vercel › Cron Jobs shows `/api/cron/daily` at `0 4 * * *`; one manual run answers `ran: true` (or `already_ran`) | Dev | the JSON answer | |
| O9 | **Migrate** workflow green for staging and production (`npm run db:indexes` as `bv_migrate`); `go-live:check` index row passes | Dev | the Actions run | |
| O10 | **Monitoring and alerts firing in a test** ([monitoring.md §5](monitoring.md)): log drain on; rules A1–A10, A12–A14 and uptime A11 created; on-call named; the three production checks fired an alert (A1 wrong passwords, A3 a Staff call to reports, A6 a skipped cron), each acknowledged | Owner + Dev | alert screenshots with times | |
| O11 | Staging rehearsal: the Playwright suite against the staging production build (`E2E_BASE=https://staging.<domain> … npm run e2e`) green; Lighthouse there (admin ≥ 90, kiosk ≥ 90 on Wi-Fi) | Dev | report links | |
| O12 | **WhatsApp** per [docs/whatsapp/setup-guide.md](../whatsapp/setup-guide.md) steps 1–9:<br>• Meta business verified; number added and verified<br>• permanent system-user token<br>• `WHATSAPP_*` set in Production (token, app secret and verify token Sensitive), `NOTIFICATIONS_PROVIDER=meta`; Preview has `WHATSAPP_TEST_ALLOWLIST`<br>• webhook verified and subscribed to `messages` and `message_template_status_update`<br>• all 8 templates **APPROVED** and **UTILITY**<br>• cron-job.org jobs for `/api/cron/notifications` (5 min) and `/api/cron/reminders` (hourly) answering 200<br>• `npm run db:roles` and `npm run db:indexes` run (3 new collections)<br>• the staging test passed: bill PDF, amounts match the print, STOP opts out; `WHATSAPP_DOCUMENT_FILENAME` and `WHATSAPP_CALLBACK_DATA` settled<br>• Settings › WhatsApp turned on | Owner + Dev | `npm run whatsapp:templates -- --status` output; the test message on the owner's phone; go-live:check WhatsApp rows PASS | |

## 3. Launch day

| # | Step | Who | How it's proved | Done |
|---|---|---|---|---|
| L1 | Production database empty (never seeded: the seed refuses it anyway). Set `SETUP_TOKEN` in Vercel Production, redeploy | Dev | `go-live:check` before setup shows `needsSetup=true` | |
| L2 | **First admin created through `/setup`** by the owner, with the setup code handed over privately. Their own password (12+ characters) | Owner | `/admin` opens | |
| L3 | **`SETUP_TOKEN` removed** from Vercel and the app redeployed; the token string destroyed | Dev | `vercel env ls production` without `SETUP_TOKEN`; `go-live:check`: setup closed + second setup refused | |
| L4 | Staff invited by the admin from Admin › Staff; each accepts and sets a password | Owner | Staff list all Active | |
| L5 | **Every admin has set their own password.** Two-step sign-in stays off (D-343, kept for go-live by D-376), so this row replaces "every admin has two-factor enabled". The owner signs off ASVS 4.3.1 (no admin MFA), 2.1.9 and 6.4.2 as accepted risks, or asks for the ready fixes ([asvs-review.md](asvs-review.md)) | Owner | `go-live:check` data row "every active admin has set their own password"; the owner's sign-off line below | |
| L6 | Store settings filled in (tax, payment methods, deposit, late fee, buffer, invoice numbering, terms, kiosk PIN); products entered or imported; labels printed | Owner | Settings saved | |
| L7 | Kiosk tablet paired (Admin › Kiosk devices); a test wishlist sent and billed, then voided | Owner + Dev | the test order voided | |
| L8 | **`npm run go-live:check -- --url https://pos.<domain>`** with `MONGODB_URI` as `bv_reports`: every row PASS | Dev | the table pasted in §4 | |
| L9 | `docs/PROGRESS.md`: Go-live → **Released**, with the date | Dev | commit | |

Owner sign-off (L5): _name, date: "I accept ASVS 4.3.1 / 2.1.9 / 6.4.2 as documented in asvs-review.md"_

## 4. Run log

### 2026-11-23: code steps, local (developer)
| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | ✅ clean |
| `npm test` (unit, component, seed guard, API client) | ✅ 162/162 |
| `npm run test:server` (route rules on an in-memory replica set; matrix regenerated) | ✅ 409/409 |
| `npm run check:contrast`, `npm run check:availability` | ✅ |
| No-mocks grep (the CI step) | ✅ no match |
| `npm run e2e` against the real backend | ✅ 18/18 (5 setup + 13 flows), 4.6 min |
| `npm run audit` against the real backend | ✅ 313/313, 11.1 min. The first live run found a serious axe issue: notes inside the Contact card's `<dl>`, only shown with masked live data. It also found a first-sign-in redirect that could stall. Both are fixed |
| Seed refusals by hand | ✅ refused: `bridal_vault`, `NODE_ENV=production`, `VERCEL_ENV=production`, a `bv_app` URI, `store_prod`, `thebridalvault` (unless `--allow-db`), `--staging` with a weak password |
| `npm run db:restore-drill` (local) | ✅ 737 documents in 20 collections; dump 154 ms, restore 2.4 s, verify 0.7 s; wrong key refused |
| `npm run go-live:check -- --url http://localhost:3100 --local` on a fresh database after `/api/setup` (+ `MONGODB_URI`) | ✅ every row PASS. 3 INFO rows are development-only: https, `/dev/design-system`, upgrade-insecure-requests. Production must pass them |

Not run here: the GitHub Actions jobs (C7), and everything in §2–§3 that needs the owner's Atlas, Vercel, AWS, Resend and DNS accounts.
