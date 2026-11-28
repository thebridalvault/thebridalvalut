# Backend open questions and defaults

**This file is canonical for backend work (D-229).** Each question has a default that the backend docs already assume, so work can go on. If the owner changes a default, update its decision row in `docs/DECISIONS.md`. Business-rule questions (OQ-03 to OQ-44) stay in `docs/01-analysis/open-questions.md`; this file lists only the ones the backend depends on, plus new ones (OQ-B*).

## Decided this phase (2026-11-17)
| ID | Question | Default | Decided by | Decision |
|---|---|---|---|---|
| OQ-30 | Hosting | **Vercel** (Node runtime functions) + **MongoDB Atlas** replica set (M10+ in production, a free or flex tier for staging) | Owner | D-236 |
| OQ-29 | Object storage | ~~AWS S3~~ **Cloudinary** (owner, 2026-11-23): public `upload` assets for product images; `authenticated` assets for ID proofs, booking photos and PDFs behind expiring signed links; signed direct uploads | Owner | D-237, D-238, D-378 |
| OQ-B1 | PDF engine for "Download PDF" and email attachments | **`@react-pdf/renderer`**: a second React layout (A4 + 80 mm) over the `src/lib/invoice.ts` models. Puppeteer was rejected as too heavy on Vercel; raw PDFKit means hand-written layout; hosted APIs send PII to a third party; dropping server PDFs drops a promised feature | Owner | D-239 |
| OQ-B2 | MFA policy | TOTP; **required for Admin**, optional for Staff (`security.requireStaffMfa`) | Owner | D-231 |

## Defaults chosen (owner to confirm)
| ID | Question | Default | Alternative | Impact if changed | Decision |
|---|---|---|---|---|---|
| OQ-03 | Currency | *Configurable* ISO 4217 + minor digits in StoreSettings; locked after the first order (D-83) | Hard-code one | Low | existing |
| OQ-04 | Tax rules | *Configurable* `inclusive \| exclusive \| none` + rates in basis points; the order snapshots the rate (`totals.taxRate`) | Per-product rates | Medium (invoice) | existing + data-model §1 |
| OQ-05 | Payment methods | *Configurable* labels; **no payment gateway**; "Deposit offset" is reserved for the server | Card terminal or gateway | High (new integration) | D-126 |
| OQ-35 / OQ-B3 | Email provider and domain | **Resend**, sent from a store subdomain, e.g. `mail.<store-domain>` (SPF, DKIM and DMARC set up in Resend). From name and address come from `StoreSettings.emailSender`, and the address must be on the verified domain (checked on save). Auth emails (invite, reset) use the same sender | SES, Postmark | Low (one transport module) | D-240 |
| OQ-B4 | Auth library | **Auth.js v5** (`next-auth@5.0.0-beta.x`, pinned to an exact version in `package.json`), credentials provider, JWT session strategy, 8 h max age (D-66) | Database sessions | Medium | D-230 |
| OQ-B5 | Password hashing | ~~argon2id via `@node-rs/argon2`~~ **bcrypt** via `@node-rs/bcrypt` (cost 12, pepper pre-hash; owner, D-368) | argon2id | Low | D-230, D-368 |
| OQ-B6 | Audit log retention | Keep indefinitely (no TTL) | 2-year TTL | Low | — |
| OQ-B7 | Daily job timing | Vercel Cron **daily at 04:00 UTC** (D-367; was hourly); the handler runs the reminders once per store day, at or after 09:00 store time | One fixed UTC time | Low | D-236 |
| OQ-B8 | Rate-limit store | MongoDB `ratelimits` with TTL (no extra service) | Upstash Redis | Low (one module) | D-243 |
| OQ-B9 | Region | Vercel function region and Atlas region next to the store (e.g. `bom1` with Atlas `ap-south-1` for an Indian store); Cloudinary is a global CDN (no region to pick) | — | Latency only | — |
| OQ-B10 | Customer PII encryption | ~~Plaintext + access control (D-241)~~ → **field-level encryption in B4** (the B4 phase prompt), keyed hashes for exact lookups; name search to decide in B4 | Atlas Queryable Encryption | Medium | D-250 |
| OQ-B11 | Held carts on the server | No (client-only in v1) | `HeldCart` collection | Low | D-242 |

## Still open (no default needed yet)
- **OQ-33 Multi-store.** Single store assumed. Multi-store would add a `storeId` to every collection (architecture).
- **OQ-39 Customer data retention.** Kept indefinitely; Admin can anonymise. Revisit for local privacy law (for example India's DPDP Act).
- **Backups.** Atlas continuous backup with point-in-time restore; the restore drill is in B8 (security tests, monitoring, hardening, backups). Retention depends on the Atlas tier (to confirm with the owner's plan).
