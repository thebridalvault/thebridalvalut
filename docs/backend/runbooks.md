# Runbooks (B8)

What to do, in order, when something goes wrong. Each runbook starts with the first 15 minutes; investigation comes after the damage is contained. Write every incident in the log at the end (§5).

**Who:** the owner (Admin, business decisions, customers) and the developer (platform, scripts). Either can start a runbook; both are told.

**Tools used below:**
- **Audit log:** `GET /api/audit` (Admin; filters `actorId`, `actorType`, `action` (e.g. `booking.*`), `entity`, `entityId`, `outcome`, `from`, `to`; cursor paging; B7).
- **Logs:** the log tool, searched by `requestId` or `event` (monitoring.md).
- **Scripts:** run from a trusted laptop with the matching database user (database-hardening.md §3):
  - `npm run auth:revoke-sessions [-- --user <id>]` (bv_app)
  - `npm run db:check-overbookings [-- --from YYYY-MM-DD]` (bv_reports)
  - `npm run db:verify-restore [-- --expect fp.json]` (bv_reports)
  - `npm run db:rotate-data-key` (bv_app)
- **Maintenance mode:** set `MAINTENANCE_MODE=1` in Vercel and redeploy; every page and API answers 503 until it is removed.

## 1. Compromised staff account

**Signs:**
- alert A1, A2 or A3 for one person;
- a new-device sign-in email the person didn't cause;
- audit rows nobody recognises (refunds, voids, big discounts, contact views at odd hours);
- a staff member says their password is known (shared, written down, phished).

**First 15 minutes:**
1. **Cut every session.** Another Admin: Staff › the person › **Sign out everywhere** (`POST /api/users/[id]/sign-out`), then **Deactivate** (step-up). Both bump `sessionVersion`, so every device is out on its next request.
   - If no other Admin can act (the only Admin is the one compromised), the developer runs `MONGODB_URI=<bv_app> npm run auth:revoke-sessions -- --user <id>`.
2. **Take back the password.**
   - If the person still controls their email: they use **Forgot password** (or an Admin sends a reset link: Staff › Send reset link, step-up). A reset bumps `sessionVersion` again.
   - Emails can't be changed through the app, so an attacker can't move the account to their own address.
3. **Admin account?** Then also check for persistence:
   - Staff list: new invites or role changes (`GET /api/audit?action=user.*&from=<first suspicious time>`).
   - Kiosk devices: newly paired tablets (`device.*`). Revoke anything unknown.
   - Settings changes (`settings.update`): payment methods, deposit, late fee, kiosk PIN.
4. **Suspected leaked secret** (not just a password)? Go to §2.

**Investigate** (same day):
- **Everything the account did:** `GET /api/audit?actorId=<id>&from=<date>`. Look for:
  - `refund`, `deposit.refund` (entity `payment`), `order.void`, `booking.cancel`;
  - discounts over the cap (`orders:discount_any` is Admin only);
  - `customer.contact.view`, `customer.id_proof.view`, `customer.delete`, `customer.merge`;
  - `user.*`, `settings.update`.
- **Sign-ins:** `user.login` rows for that user (success and failure) and their `ipHash`/`userAgent`. In the logs: `auth.login_failed` by `userId`, `authz.denied` by `actorId`.
- **Personal data:** customer contact details or ID proofs viewed by the attacker are a personal data breach. Note which customers (the audit rows have the ids), keep the evidence, and the owner decides with legal advice on telling the customers and the authority under the applicable law (in India, the Digital Personal Data Protection Act, 2023).

**Recover:**
- **Money.** Payments, receipts and audit rows can't be edited or deleted (append-only, enforced by the database user too). Correct money with new entries: a refund reversed by a new payment, with a reason.
- **Reactivate** only after a new password and a conversation: how it leaked, a password manager, no shared passwords.
- **Tune** the alert that should have fired earlier.

## 2. Leaked secret

**Rule:** rotate first, investigate second. A secret pushed to GitHub, pasted in a chat, shown on a screen share, or on a lost laptop counts as leaked even if "nobody saw it". Deleting the commit doesn't help: rotate. CI's gitleaks job is there to catch it *before* merge.

| Secret | What someone could do with it | Do now | Then check |
|---|---|---|---|
| `MONGODB_URI` (`bv_app` password) | Read and change all app data from anywhere the access list allows (it can't alter audit rows or payments) | Atlas › Database Access › bv_app › new password → Vercel → redeploy (key-rotation.md §3) | Atlas Database Auditing for `authenticate` from unknown sources; the access list hasn't been widened |
| Atlas or Vercel login | Everything | Change the password, check MFA is on, remove unknown members/API keys; then rotate every secret below | Atlas and Vercel activity logs |
| `CLOUDINARY_API_SECRET` | Read, overwrite or delete every file: **ID proofs**, booking photos, invoices, product photos | Cloudinary › Settings › API Keys › generate a new pair, deactivate the leaked one now → Vercel → redeploy (key-rotation.md) | Cloudinary's usage and Admin API reports since the leak; if ID proofs were read, §1 "personal data" |
| `RESEND_API_KEY` | Send email as the store: phishing your own customers | Resend › delete the key; new key → Vercel → redeploy | Resend's log of sent emails for ones the app didn't send |
| `WHATSAPP_ACCESS_TOKEN` | Send WhatsApp messages as the business | Meta › revoke the token; new one → Vercel → redeploy | Meta message history |
| `WHATSAPP_APP_SECRET` | Forge webhook calls: mark messages delivered, opt customers out, plant replies | Meta app › reset the app secret → Vercel → redeploy | Notifications and WhatsAppInbound rows created since the leak; `customer.whatsapp.opt_out` audit rows |
| `DATA_ENCRYPTION_KEY` | With a copy of the database or a backup: read customer phone, email, address, ID-proof locations. Alone: nothing | key-rotation.md §2, and retire the previous key **at once** (old emailed links stop) | Could the database or a backup have leaked too? If so, it's a personal data breach (§1) |
| `HASH_PEPPER` | With a database copy: guess passwords offline (bcrypt, still slow) and IP hashes. Alone: little | key-rotation.md §3: new value, redeploy; everyone resets their password through "Forgot password" | Same question as above |
| `AUTH_SECRET` | Decrypt captured session cookies (but sessions also need their `AuthSession` row, so it can't mint new ones) | key-rotation.md §1 (signs everyone out) + `npm run auth:revoke-sessions` | `user.login` and `session.*` audit rows around the leak |
| `CRON_SECRET` | Run the daily job early. It never sends an email twice, so the harm is small | New value → Vercel → redeploy | `cron.completed` lines at unexpected times |
| `SETUP_TOKEN` | Nothing once an Admin exists | Unset it | — |

After any leak: note what leaked, when it was found, when it was rotated, and what the checks showed, in §5.

## 3. Data restore

**When:**
- data deleted or damaged by mistake: a script, a bug, a wrong bulk edit;
- malicious deletion;
- a region outage that outlasts Atlas's own failover.

**Never restore over production first.** Restore beside it, check, then decide.

1. **Stop the bleeding.**
   - If the cause may still be running (a script, a compromised account), stop it: §1 or §2.
   - If the app is writing wrong data, turn on **maintenance mode**. Kiosks and the POS show the maintenance page.
2. **Pick the restore point:** the last minute before the damage. Use the audit log and logs to find the first bad write (`requestId`, `at`). Continuous backup restores to any minute in the last 7 days; before that, the nearest snapshot (daily for 7 days, weekly for 4 weeks, monthly for 12 months).
3. **Restore into a new cluster** `tbv-restore`, following the drill procedure (database-hardening.md §6, steps 2–5):
   - `npm run db:verify-restore` as `bv_reports` must pass;
   - if the backup predates a key rotation, set that key as `DATA_ENCRYPTION_KEY_PREVIOUS` and run `npm run db:rotate-data-key` on the restored cluster (key-rotation.md §2).
4. **Choose how to bring the data back:**

   | Option | When | How |
   |---|---|---|
   | **Repair in place** | A few records or one collection are wrong; everything else since is good | Export the good documents from `tbv-restore` (`mongoexport --query '{"_id":…}'` as bv_reports) and import them into production with a **temporary** user holding `readWrite` on just that collection, created for the repair and deleted right after. Never for `auditlogs` or `payments` (append-only: add correcting entries instead) |
   | **Cut over** | Damage is widespread | Create `bv_app`/`bv_migrate`/`bv_reports` and the custom roles on `tbv-restore` (or rename it as the new production cluster), set up its network access (§2 of database-hardening.md), point `MONGODB_URI` at it, run `npm run db:indexes`, redeploy, turn maintenance mode off. Everything written after the restore point is gone |

5. **After a cut-over, reconcile the gap** between the restore point and now:
   - **Sales and rentals:** re-enter them from the POS receipts, card terminal and UPI statements, and the dashboard's last export.
   - **Bookings:** run `npm run db:check-overbookings`, then call customers whose bookings were lost.
   - **People and devices:** staff sign in again (sessions after the restore point are gone); kiosks paired after it are unpaired, so pair them again.
6. **Record** the restore point, RPO and RTO, and what was re-entered, in §5. Delete `tbv-restore` once production is stable (keep it a week if you cut over to a different cluster).

## 4. Suspected double-booking

**Signs:**
- alert A7 (`booking.overbooked`, checked once a day by the cron, D-367);
- two customers holding bookings for the same dress on the same day;
- a complaint at pickup.

1. **Confirm and classify** (bv_reports, read only):
   ```sh
   MONGODB_URI=<bv_reports> npm run db:check-overbookings -- --from <a week ago>
   # {"kind":"overbooked","sku":"LEH-001","day":"2026-12-04","blocked":2,"stockQty":1,"bookingNumbers":["BK-2026-000016","BK-2026-000025"]}
   ```

   | Kind | Means | Do |
   |---|---|---|
   | `late_return` | The earlier renter is overdue, so the item is still out (it blocks until today + cleaning buffer) and runs into the next booking. Not a system fault; the dashboard already shows it | Call the late customer (late fee applies at return). Prepare the next customer: alternative dress or a later pickup |
   | `short` | A damaged or lost return lowered the usable stock below what's booked | Repair or replace the item, or rebook one customer |
   | `overbooked` | The stored windows overlap beyond stock: **the hard rule was broken** | Steps 2–5 |

2. **Customers first.**
   - The booking made first (lower booking number, earlier `createdAt`) keeps the item.
   - Call the other customer before their pickup day and offer: a comparable dress, other dates (Extend / Edit dates re-checks availability), or cancellation with a full refund (Admin, step-up).
   - Don't delete either booking: cancel the one that gives way, with a reason.
3. **Keep the evidence** before changing anything:
   - **Audit rows:** both bookings' (`GET /api/audit?entity=booking&entityId=<id>`); the product's (`entity=product`), where stock, buffer or status edits matter; and the orders'.
   - **Logs:** the `requestId` of each creating request; the `http.request` lines around those times.
   - **The windows:** the bookings' current `lines[].blockedFrom/blockedUntil` and status history.
4. **Find the path.** Which action produced the overlap?
   - **Checkout** (`order.create`, re-checks inside a transaction under the product lock).
   - **Extend or date edit** (`booking.extend`, `booking.date_edit`, re-checked under the order lock).
   - **Early pickup**, or a **stock edit** (`product.update` lowering `stockQty` after both were booked: `short`, or `overbooked` if the stored windows now exceed it).
   - **A restore** (§3).
   - **A write with no audit row:** something bypassed the app (Atlas Database Auditing shows who). That's §2 territory.

   If the path is unknown and could repeat, set the product **out of service** until it's understood.
5. **Fix and prove it.**
   - Reproduce the path as a failing server test (the B5 race tests in `src/server/b5-bookings.server-test.ts` are the template), fix it, deploy.
   - Run `npm run db:check-overbookings` again; the next cron run (daily, or trigger it with `POST /api/cron/daily`) must log no `booking.overbooked`.
6. **Record** it in §5, with what each customer was offered and chose.

## 5. Incident log

One row per incident, newest first. Details (timeline, evidence links) go in a dated note in the team's shared drive, not in this repo: they may contain personal data.

| Date | Runbook | What happened | Impact (customers, money, data) | Fixed by | Follow-up |
|---|---|---|---|---|---|
| | | | | | |
