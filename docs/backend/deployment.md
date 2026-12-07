# Deployment

How The Bridal Vault is deployed and configured (go-live, D-369–D-377). Hosting is Vercel (Node functions, region `bom1`) with MongoDB Atlas, Cloudinary (files, D-378), and Resend (OQ-30, D-236). For the launch steps and their evidence, see [go-live.md](go-live.md).

The other runbooks are referenced here, not repeated:
- Atlas: [database-hardening.md](database-hardening.md)
- Logs and alerts: [monitoring.md](monitoring.md)
- Email DNS: [email.md](email.md) §3
- Secret rotation: [key-rotation.md](key-rotation.md)
- Incidents: [runbooks.md](runbooks.md)

## 1. Environments

| | Development | CI e2e | Staging | Production |
|---|---|---|---|---|
| Where | a laptop, `npm run dev` | GitHub Actions `e2e` job | Vercel **Preview** for the `staging` branch, custom domain `staging.<domain>` | Vercel **Production** (`main`), `pos.<domain>` |
| Database | local replica set, `bridal_vault_dev` | in-memory replica set `tbv_e2e` (scripts/e2e/run.ts) | own Atlas cluster (Flex/M0), database `tbv_staging` | dedicated M10+ `bridal_vault`, ap-south-1 |
| Data | `npm run db:seed` | seeded by the suite | `npm run db:seed -- --reset --staging` | **never seeded**: first admin through `/setup` |
| Files | `.data/storage` (no Cloudinary env) | `.data/storage` | own Cloudinary product environment | own Cloudinary product environment |
| Email | `.data/outbox` (no Resend key) | `.data/outbox` | Resend, staging subdomain | Resend, verified domain |
| Secrets | `.env.local` (never committed) | random per run | Vercel env, scope *Preview* (`staging` branch) | Vercel env, scope *Production*, marked **Sensitive** |

There is no mock mode. Every environment runs the real API, and `NEXT_PUBLIC_API_MODE` / `NEXT_PUBLIC_API_LIVE` are gone (D-369).

## 2. Environment variables

The server validates every variable once at start (`src/server/env.ts`). In production a missing or unsafe value makes every request answer `503` and logs the variable's name, never its value.

Required columns: **R** = required, **O** = optional, **—** = don't set.

| Variable | Dev | Staging | Production | Notes |
|---|---|---|---|---|
| `MONGODB_URI` | R | R | R | Production: `mongodb+srv://bv_app:…@…/bridal_vault?retryWrites=true&w=majority&authMechanism=SCRAM-SHA-256`. TLS and SCRAM are enforced, and a privileged user is refused (database-hardening.md §3–4) |
| `MONGODB_DB` | O | O | — | Overrides the URI's database name |
| `MONGODB_MIGRATE_URI` | — | **GitHub only** | **GitHub only** | `bv_migrate`, used by the Migrate workflow (§4). Never in Vercel |
| `APP_URL` | O | R | R | The public origin, https. CSRF accepts only this Origin; links in emails use it; the session cookie becomes `__Host-tbv.session` |
| `AUTH_SECRET` | R | R | R | `openssl rand -base64 32`. Changing it signs everyone out |
| `DATA_ENCRYPTION_KEY` | R | R | R | 32 bytes base64. **Back it up outside Vercel** (database-hardening.md §7). Losing it loses every customer's contact details |
| `DATA_ENCRYPTION_KEY_VERSION`, `_PREVIOUS` | — | — | during rotation | key-rotation.md §2 |
| `HASH_PEPPER` | R | R | R | 32+ chars, backed up with the key. Changing it means everyone resets their password |
| `CRON_SECRET` | O | R | R | 32+ chars. Vercel Cron sends it as `Authorization: Bearer …` (§5) |
| `SETUP_TOKEN` | O | first run only | **first run only** | 32+ chars. Delete it and redeploy once the first admin exists (go-live step 1) |
| `TRUST_PROXY` | `false` | `true` | `true` | Vercel overwrites `X-Forwarded-For`, so per-IP limits work. On Vercel the app refuses to start without it (D-374) |
| `RESEND_API_KEY`, `EMAIL_FROM_DOMAIN` | — | R | R | email.md §3. Sending-only API key |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | — | R | R | §6. Unset in development means the local store. The secret is **Sensitive** |
| `WHATSAPP_*` | — | O | R | Customer bills and reminders, staff invites (docs/whatsapp/setup-guide.md §5). Production: `WHATSAPP_ACCESS_TOKEN`, `_PHONE_NUMBER_ID`, `_APP_SECRET`, `_WEBHOOK_VERIFY_TOKEN`; `WHATSAPP_BUSINESS_ACCOUNT_ID` and `_APP_ID` for the template script. Unset, customer messages fail with "not set up", visible in Messages |
| `NOTIFICATIONS_PROVIDER` | console | console | meta | `console` logs a masked preview and sends nothing |
| `WHATSAPP_TEST_ALLOWLIST` | — | R on Preview | — | Outside Vercel production, real sends reach only these E.164 numbers |
| `MAINTENANCE_MODE` | — | O | O | `1` = every page and API answers 503 (§7) |
| `MONGODB_SHARED_TIER` | — | O | O | `true` only on an Atlas free/Flex cluster: SCRAM-SHA-1 and a `readWrite@<db>` user allowed (D-380). Remove after moving to M10+ with `bv_app` |
| `SLOW_QUERY_MS` | — | O | O | Default 500 (monitoring.md A5) |
| `SEED_PASSWORD` | O | R for `--staging` | — | The seed refuses production anyway (D-370) |
| `NEXT_DIST_DIR`, `DEV_ORIGINS` | O | — | — | A second dev server; a LAN tablet |

### TRUST_PROXY and AUTH_TRUST_HOST
- **`TRUST_PROXY=true` on Vercel, `false` anywhere else** unless a proxy you control overwrites `X-Forwarded-For`. With `false`, every client reads as `unknown`, and the per-IP sign-in, pairing and setup limits become one shared bucket. With `true` behind a proxy that doesn't overwrite the header, a client can pick its own IP.
- **`AUTH_TRUST_HOST` and `AUTH_URL` are not used** (D-374). Auth.js never sees a browser's `Host` header: `src/auth.ts` builds every request it hands to Auth.js from `APP_URL`. So `trustHost: true` in `src/auth.config.ts` is safe on any host, and the public origin is pinned by `APP_URL` alone. Don't set `AUTH_TRUST_HOST`: it changes nothing here.

## 3. Vercel project

1. **Import the GitHub repo.**
   - Framework Next.js; build `npm run build`; Node 24.
   - Function region **`bom1`** (Mumbai, next to Atlas ap-south-1). `vercel.json` pins it (`"regions": ["bom1"]`), so a project left on Vercel's default (`iad1`, Washington) can't happen by accident: every database round trip from `iad1` to Mumbai costs about 200 ms, and a page makes several in a row (docs/performance/explained.md). If the cluster ever moves, change both together.
2. **Git:**
   - Production branch `main`.
   - Preview deployments only for `staging` (Settings › Git › Ignored Build Step: `[ "$VERCEL_GIT_COMMIT_REF" = "staging" ] || [ "$VERCEL_ENV" = "production" ] && exit 1 || exit 0`), so PR branches never get the staging secrets.
3. **Environment variables** from §2: Production scope for production, Preview scope limited to the `staging` branch for staging, every secret **Sensitive**. Redeploy after any change: values are read at start.
4. **Network:** follow database-hardening.md §2. Use Secure Compute or static egress IPs, never `0.0.0.0/0`.
5. **Domains:** `pos.<domain>` (production) and `staging.<domain>` (staging). Vercel issues the certificates; the app sends HSTS.
6. **Deployment Protection:** Vercel Authentication on Preview, so the staging URL isn't public.
7. **Log drain** to the alerting tool (monitoring.md §5).

## 4. Indexes on every deploy

Production never builds indexes or collections at boot: `bv_app` can't (database-hardening.md §1, §3). `npm run db:indexes` does it as `bv_migrate`:
- syncs every model's indexes;
- applies the bookings and payments validators.

It refuses to run against a remote database without `MONGODB_MIGRATE_URI` (D-375).

**Workflow `.github/workflows/migrate.yml`** runs on every push to `main` that passes CI, and on demand (*Run workflow*):

| Job | GitHub Environment | Secrets in that environment |
|---|---|---|
| `staging` | `staging` | `MONGODB_MIGRATE_URI` (staging cluster), `ATLAS_GROUP_ID`, `ATLAS_PUBLIC_KEY`, `ATLAS_PRIVATE_KEY` |
| `production` (after staging) | `production`, **required reviewer** = the owner | the same names, production values |

Each job (`.github/actions/db-indexes`):
1. adds this runner's IP to the Atlas access list for one hour (database-hardening.md §2);
2. prints the dry-run diff;
3. runs `npm run db:indexes`;
4. removes the entry, even on failure.

The Atlas API key needs only the **Project Network Access Manager** role.

**Vercel deploys the same commit by itself**, at the same time (owner's choice: Git auto-deploy). So a release that changes indexes must be **additive first**:
- add the new index, and keep queries working without it;
- drop an index only in a later release.

The B5 validators follow the same rule: loosen first, tighten later. When an index is big, run *Migrate* by hand before merging.

## 5. Cron

- **Vercel Cron (daily):** `vercel.json` schedules `GET /api/cron/daily` at `0 4 * * *` (04:00 UTC = 09:30 India, D-367).
  - Once per store day, from 09:00 store time, it closes T7a and runs the double-booking scan.
  - On every run it also creates the WhatsApp reminders and sends what is due. This is the safety net (email.md §2).
- **External scheduler (D-384):** the project stays on Vercel Hobby, which allows one cron a day. **cron-job.org** calls the two WhatsApp jobs with `Authorization: Bearer $CRON_SECRET`:

  | Job | Method and URL | Schedule | What it does |
  |---|---|---|---|
  | Send messages | `POST https://pos.<domain>/api/cron/notifications` | every 5 minutes (`*/5 * * * *`) | Sends due messages, retries and messages after quiet hours, within a 45-second budget |
  | Reminders | `POST https://pos.<domain>/api/cron/reminders` | hourly, at minute 0 (`0 * * * *`) | Queues pickup, return and overdue reminders at their store-local time |

  - Both jobs are idempotent: a late, repeated or overlapping call sends nothing twice.
  - Turn on cron-job.org's failure email.
  - Step by step: docs/whatsapp/setup-guide.md §7.
  - To move to Vercel Pro later, add these two schedules to `vercel.json` and turn off the cron-job.org jobs.
- **Auth:** Vercel Cron runs on **Production deployments only** and sends `Authorization: Bearer $CRON_SECRET` when `CRON_SECRET` is set. Any other caller gets 401 on all three routes (`go-live:check` checks this).
- **Manual run:** `curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://pos.<domain>/api/cron/daily`, and the same for `/api/cron/notifications` and `/api/cron/reminders`.
- **Missed run:**
  - monitoring.md A6 alerts on a failed run, and on no daily run for 26 hours.
  - A12 alerts when the message job hasn't run for 30 minutes.

## 6. Object storage (Cloudinary)

**One Cloudinary product environment per deployment** (staging and production apart, D-378). Its cloud name, API key and API secret are `CLOUDINARY_*` (Dashboard → Settings → API Keys). The app is the only signer: the secret never reaches a browser.

| Area | Delivery type | Holds | Access |
|---|---|---|---|
| private | `authenticated` | `tmp/` raw uploads, `booking-photos/`, `id-proofs/`, `documents/` (invoices; `documents/sent/` = emailed copies) | Never on a public URL; read only through the download API's signed links, which expire (5 minutes; booking photos 15) |
| public | `upload` | `products/` (re-encoded WebP) | `https://res.cloudinary.com/<cloud>/image/upload/products/…`, Cloudinary's CDN |

How keys map (`src/server/storage.ts`): `.webp` keys are `image` resources (the public ID drops `.webp`). Everything else, meaning raw uploads and PDFs, is stored as a `raw` resource, byte for byte, so Cloudinary never parses an untrusted file.

**Settings in the Cloudinary console:**
- *Settings → Upload → Upload presets:* no **unsigned** presets. Every upload is signed by the server for one public ID.
- *Settings → Security:* turn on **Strict transformations**. The app never asks Cloudinary for a transformation (Next's image optimizer resizes), so nobody else can either.
- PDF delivery on public URLs can stay off: PDFs are `raw` + `authenticated` and only leave through the download API.

**Uploads:** the browser POSTs a signed form straight to `https://api.cloudinary.com/v1_1/<cloud>/raw/upload`. The CSP's `connect-src` allows that host when `CLOUDINARY_CLOUD_NAME` is set (`src/proxy.ts`). Cloudinary needs no CORS setup.

**Cleanup:** Cloudinary has no per-prefix lifecycle rules, so the daily cron sweeps instead:
- `tmp/` after 1 day: uploads that were never completed;
- `documents/sent/` after 8 days: emailed links last 7.

A sweep error is logged as `storage.delete_failed` and doesn't fail the run.

**Malware scan of ID proofs** (ASVS 12.4.2): photos are re-encoded, and PDFs that carry scripts, launch actions or attachments are refused (`checkPdf`). S3's GuardDuty scan has no built-in Cloudinary equivalent. If the plan offers a malware-detection add-on, turn it on for `id-proofs/` (D-378).

**Staging:** its own product environment with its own keys, so staging can never read or delete production files.

## 7. Releasing

1. Open a PR. CI runs `verify` (typecheck, lint, the no-mocks guard, unit and server tests, build), `e2e` (Playwright on the real backend) and `security`. `main` is protected: a PR with green CI and one review.
2. Merge to `staging` first for anything that touches money, bookings, auth or the schema. Vercel deploys staging, and the *Migrate* workflow can be run on demand for the staging database. Run the suite against the production build there: `E2E_BASE=https://staging.<domain> E2E_SEED_PASSWORD=… E2E_PASSWORD=… npm run e2e`. Lighthouse and bundle sizes run there too (`node scripts/lighthouse.mjs https://staging.<domain>`).
3. Merge to `main`. Vercel deploys production while *Migrate* waits for the owner's approval, then syncs the indexes (§4).
4. Risky changes (a data migration, a key rotation): set `MAINTENANCE_MODE=1`, redeploy, do the work, unset it, and redeploy.
5. Afterwards, check `npm run go-live:check -- --url https://pos.<domain>` and the alert dashboard.

**Rolling back:** Vercel › Deployments › the previous one › *Promote to Production*. Indexes stay, which is harmless because changes are additive first (§4). A bad data change is restored as in runbooks.md §3.

## 8. Email domain

Follow [email.md](email.md) §3. Then verify the records from any machine:

```sh
D=mail.thebridalvault.in                     # = EMAIL_FROM_DOMAIN
dig +short TXT resend._domainkey.$D          # the DKIM key Resend showed
dig +short MX  send.$D                       # 10 feedback-smtp.<region>.amazonses.com
dig +short TXT send.$D                       # "v=spf1 include:amazonses.com ~all" (exactly one SPF record)
dig +short TXT _dmarc.$D                     # "v=DMARC1; p=none; …" at launch, tightened later (email.md §3)
```

Finally, send a test from Admin › Settings › Emails › *Send a test* to a Gmail and an Outlook address. Both must show SPF, DKIM and DMARC as **pass**.
