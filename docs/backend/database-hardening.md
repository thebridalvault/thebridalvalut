# Database hardening: MongoDB Atlas (B8)

Every step to set up and keep the production database safe, what the code enforces on its own, and the restore drill log. Decisions D-350–D-353. Do the steps in order. Tick them in the checklist (§9) with the date and who did it.

**What the code already enforces** (it fails closed: every API answers 503 until fixed):
- **TLS and SCRAM-SHA-256.** Production `MONGODB_URI` must ask for TLS and may not skip certificate checks or ask for another auth mechanism (`mongoUriProblems()` in `src/server/env.ts`); `connectDb()` always signs in with SCRAM-SHA-256 (D-379).
- **No privileged user.** The running app refuses an unauthenticated connection or a user holding a cluster, admin, owner or plain `readWrite` role (`assertLeastPrivilege()` in `src/server/db.ts`, event `db.privileged_user`).
- **Shared-tier exception (D-380, owner).** On an Atlas free/Flex cluster (no SCRAM-SHA-256 for its users, no custom roles), `MONGODB_SHARED_TIER=true` lets the driver sign in with SCRAM-SHA-1 (still over TLS) and accepts `readWrite` on the app's own database only; admin and any-database roles stay refused. Such a user can update or delete payments and audit rows, which `bv_app` can't. Every connection logs `db.shared_tier`. Remove the variable after moving to M10+ with `bv_app`.
- **No schema changes from the app.** Production builds no indexes and creates no collections on boot (`autoIndex`/`autoCreate` off). Only `npm run db:indexes`, as `bv_migrate`, does.
- **Audit retention.** Audit rows expire after two years through a TTL index (§8).
- **Proven on a real server.** `src/server/b8-database.server-test.ts` creates these exact roles on an auth-enabled replica set (SCRAM-SHA-256 only) and checks:
  - `bv_migrate` builds everything but can't read or write a document;
  - `bv_app` runs sign-in, a customer save and a paid rental checkout, and is refused by the server any update or delete of audit rows, payments or receipts, and any index, validator, collection or user change;
  - `bv_reports` reads and can't write;
  - root and anonymous connections are refused;
  - a SCRAM-SHA-1 login fails.

## 1. Dedicated production cluster

1. In Atlas, create an **Organization › Project `bridal-vault-prod`** used for nothing else. Staging and development get their own project and cluster; production data is never copied to them (restore drills restore into a temporary cluster in this project, §6).
2. **Cluster:** dedicated tier **M10 or larger**. Shared tiers (M0/M2/M5, Flex) have no continuous backup, private networking or custom backup policies.
   - Provider AWS, region **`ap-south-1` (Mumbai)**. Set the Vercel function region to `bom1` (Mumbai) to match.
   - Three-node replica set (the default). Transactions need it.
   - MongoDB 8.0 or later.
3. **Project access:** only the owner and the developer, each with their own Atlas login and MFA on. Give the developer **Project Data Access Read/Write** or **Project Owner** only while setting up, then **Project Read Only**. Nobody's personal login goes in an app connection string.
4. Turn on **Atlas Database Auditing** (Advanced settings › Database Auditing) for authentication failures and role, user and network changes (`authenticate`, `createUser`, `dropUser`, `createRole`, `updateRole`, `grantRolesToUser`, `dropDatabase`, `dropCollection`). Turn on project **Activity Feed alerts** for: user or role changed, IP access list changed, backup policy changed, cluster paused or deleted.

## 2. Network access: never `0.0.0.0/0`

The IP access list starts empty, and stays empty of `0.0.0.0/0` forever. Pick one path for the app, in order of preference:

| Option | How | Notes |
|---|---|---|
| **A. Private endpoint / VPC peering** | Vercel **Secure Compute** (dedicated network + VPC peering, Enterprise plan) → Atlas **Network Access › Private Endpoint** (AWS PrivateLink) or **Peering** to that VPC | Traffic never crosses the internet; the access list can stay empty |
| **B. Fixed egress IPs** | Vercel **static IPs** for the project (where the plan offers them) → add exactly those IPs (`/32`) to the Atlas IP access list, comment `vercel-prod` | Confirm the plan's static-IP feature covers Functions before choosing it |
| C. Neither available | Don't launch on an open access list. Choose A or B, or move the functions to a host with fixed egress | — |

- **Deploy step (`npm run db:indexes` as `bv_migrate`).** It runs from CI, whose IP changes every time. Add a **temporary** access-list entry for the runner's IP (Atlas Admin API `POST /groups/{groupId}/accessList` with `deleteAfterDate` = now + 1 hour), run the step, then delete the entry. A self-hosted runner with a fixed IP, added permanently with the comment `deploy-runner`, also works.
- **People.** The owner and developer never add their home IP permanently. For a one-off look, add a temporary entry (Atlas UI › "This entry is temporary", 6 hours) and connect as `bv_reports`.

## 3. Database users and roles

Three users. Their roles are printed from the models, so a new collection or a new append-only model can't be forgotten:

```sh
npm run db:roles                     # Atlas Admin API bodies, one JSON per line
npm run db:roles -- --format mongosh # createRole() for a self-managed server or a drill
npm run db:roles -- --db bridal_vault
```

| User | Role | Can | Cannot | Used by |
|---|---|---|---|---|
| `bv_app` | custom `bv_app` | `find`, `insert`, `update`, `remove` on each app collection; **only `find` and `insert` on `auditlogs`, `payments`, `receipts`, `returnrecords`** | update or delete an audit row, payment, receipt or return record; create or drop indexes, collections or validators; manage users; touch another database | the app on Vercel (`MONGODB_URI`) |
| `bv_migrate` | custom `bv_migrate` | `listCollections`, `listIndexes`, `createCollection`, `createIndex`, `dropIndex`, `collMod` on the app database | read or write any document; drop a collection or the database; manage users | `npm run db:indexes` in the deploy step only (`MONGODB_MIGRATE_URI`) |
| `bv_reports` | built-in `read@bridal_vault` | read | write anything | `npm run db:verify-restore`, `db:check-overbookings`, a one-off look |

The prompt asked for find + insert only on `auditlogs` and `payments`. Receipts and return records are append-only in the models too (`appendOnly()`), so they get the same grant (stricter, D-351).

**Atlas steps:**
1. **Database Access › Custom Roles › Add.** Create `bv_app` and `bv_migrate` exactly as `npm run db:roles` prints them: in the UI, or with `POST /api/atlas/v2/groups/{groupId}/customDBRoles/roles` using each printed line as the body. Re-run it after any model change and diff it against Atlas: a new collection needs its grant before the deploy that uses it.
2. **Database Access › Add New Database User**, three times:
   - authentication **Password**, a generated 32+ character password;
   - roles as in the table;
   - **Restrict Access to Specific Clusters** = the production cluster only.

   No app or script ever connects as an Atlas admin (`atlasAdmin`, `readWriteAnyDatabase` and the like). The app refuses to start serving if it does (`db.privileged_user`).
3. **Vercel environment** (Production, Sensitive):
   - `MONGODB_URI=mongodb+srv://bv_app:<password>@<cluster>/bridal_vault?retryWrites=true&w=majority&authMechanism=SCRAM-SHA-256`;
   - **not** `MONGODB_MIGRATE_URI`: the app has no use for it.
4. **CI secret** (GitHub › Environments › production, required reviewer): `MONGODB_MIGRATE_URI` with the `bv_migrate` user, for the deploy job that runs `npm run db:indexes`. That job is `.github/workflows/migrate.yml` (go-live, D-375; deployment.md §4); it also needs `ATLAS_GROUP_ID` and an Atlas API key with only the Project Network Access Manager role to open the access list for its runner.
5. Store each password only in the team password manager (§7) and in the one place that uses it.

**Customer purge** (D-295, after `financialRetentionYears`): it will need to delete payments, which `bv_app` can't. When it is built, it runs as a separate maintenance user with `remove` on those collections, from the deploy pipeline, never from the app.

## 4. TLS, authentication, encryption at rest

- **TLS:** Atlas accepts only TLS connections. Set **Advanced Settings › Minimum TLS Protocol Version = TLS 1.2**.
  - The app's URI uses `mongodb+srv://` (TLS on by default).
  - Production refuses `tls=false`, `ssl=false`, `tlsInsecure`, `tlsAllowInvalidCertificates`, `tlsAllowInvalidHostnames` and `tlsDisableOCSPEndpointCheck` (`env.ts`, tested).
- **SCRAM-SHA-256:** production `connectDb()` passes `authMechanism: SCRAM-SHA-256` to the driver and refuses a URI asking for another, so the driver never negotiates SHA-1 (D-379). The drill and the b8-database test create users with `mechanisms: ['SCRAM-SHA-256']` and check that a SHA-1 login fails.
- **Encryption at rest:** Atlas encrypts every cluster's storage (AES-256) by default; confirm it under the cluster's Security tab.
  - Recommended: **Encryption at Rest using your Key Management** (AWS KMS) so storage keys can be revoked independently.
  - Snapshots inherit the cluster's encryption.
- **Field-level:** customer phone, email, address and ID-proof keys, and wishlist phones, are already AES-256-GCM ciphertext in the documents (B4, `DATA_ENCRYPTION_KEY`). A database or backup copy alone reveals none of them (drill §6).

## 5. Backups: continuous, with point-in-time restore

Cluster › **Backup** › Edit Backup Policy:
1. **Cloud Backup: on. Continuous Cloud Backup: on**, restore window **7 days** (point in time to the minute within the last 7 days).
2. Snapshot policy: retain **daily 7 days, weekly 4 weeks, monthly 12 months**. An hourly snapshot (kept 2 days) shortens restores of recent mistakes. Snapshot time **03:00 Asia/Kolkata** (21:30 UTC), after closing and before the 04:00 UTC daily cron.
3. Optional: **Snapshot Distribution** to a second region (`ap-southeast-1`) for a region outage.
4. Recommended: **Backup Compliance Policy** (Project › Backup Compliance). Nobody, including a project owner, can then delete snapshots or shorten retention without Atlas Support. Turn it on after the policy above is final.

Admin API equivalent (`PATCH /api/atlas/v2/groups/{groupId}/clusters/{clusterName}/backup/schedule`):

```json
{
  "referenceHourOfDay": 21,
  "referenceMinuteOfHour": 30,
  "restoreWindowDays": 7,
  "policies": [{ "policyItems": [
    { "frequencyType": "hourly",  "frequencyInterval": 6, "retentionUnit": "days",   "retentionValue": 2 },
    { "frequencyType": "daily",   "frequencyInterval": 1, "retentionUnit": "days",   "retentionValue": 7 },
    { "frequencyType": "weekly",  "frequencyInterval": 6, "retentionUnit": "weeks",  "retentionValue": 4 },
    { "frequencyType": "monthly", "frequencyInterval": 40, "retentionUnit": "months", "retentionValue": 12 }
  ] }]
}
```
(`frequencyInterval` for weekly is the day of the week, 1 = Monday … 7 = Sunday; for monthly, 40 = the last day of the month. Check the current API reference when applying.)

## 6. Restore drill

**Rules:**
- Never restore over production.
- Restore into a temporary cluster in the production project, verify it, record the result, delete the cluster.
- Do it before launch, then every 6 months and after any change to the backup policy.

**Procedure (Atlas, point in time):**
1. **Fingerprint the source.** Note a restore point a few minutes in the past (the RPO being tested). If possible, take the fingerprint of production at that moment: `MONGODB_URI=<bv_reports URI> npm run db:verify-restore -- --fingerprint > fingerprint.json`. Otherwise compare counts by eye.
2. **Create `tbv-drill`.** An M10 in the same region, empty, with no access list entries but a temporary one for the machine doing the drill.
3. **Restore.** Production cluster › Backup › Restore › **Point in Time** › the noted time › target `tbv-drill`. Note the start time.
4. **Users.** Create `bv_reports` on `tbv-drill`: Atlas users are per project, so a project-wide user already works if it isn't restricted to the production cluster. Otherwise create a drill-only one.
5. **Verify.** `MONGODB_URI=<tbv-drill bv_reports URI> DATA_ENCRYPTION_KEY=<from the key store, §7> npm run db:verify-restore -- --expect fingerprint.json`. Every line must be ✓:
   - collections, indexes (incl. the audit TTL) and validators;
   - every encrypted value opens with the separately kept key;
   - no product booked beyond its stock;
   - the same documents as the fingerprint.

   Note the end time.
6. **Record** the RPO (restore point vs. the newest data that survived) and RTO (step 3 start to step 5 end) in the log below. Then **terminate `tbv-drill`** and remove its access-list entry.

**Local drill (the procedure and the checks, no Atlas):** `npm run db:restore-drill`.
- Starts two throwaway replica sets.
- Seeds the first and builds its indexes and validators, then fingerprints it.
- Dumps it with `mongodump --gzip` and restores it with `mongorestore --drop` into the second.
- Verifies the restore with the right key (all checks pass) and with a wrong key (the encrypted-values check must fail).
- Needs the MongoDB Database Tools; writes `.data/restore-drill/<date>.json`.

### Drill log

| Date | Kind | Restore point → verified | Documents | Result | By |
|---|---|---|---|---|---|
| 2026-11-19 | Local (`npm run db:restore-drill`, MongoDB Database Tools 100.16.1, mongod 8.2, seed data) | dump 0.1 s, restore 2.5 s, verify 0.7 s (3.1 s restore → verified); 36 KB archive | 733 in 20 collections, identical id fingerprints | ✓ every check; wrong key refused ✓ | B8 (developer) |
| _pending_ | Atlas point-in-time into `tbv-drill` | | | | Owner + developer, before launch (the production cluster doesn't exist yet) |

## 7. `DATA_ENCRYPTION_KEY`: backed up apart from the database

A database backup without the key is unreadable where it matters (customer contact details, ID-proof locations). The key without a backup is useless. **Never keep them together.**

1. **Where it lives:**
   - **Vercel** › Project › Environment Variables (Production, **Sensitive**: write-only after saving);
   - the **team password manager** (a vault only the owner and developer can open), item "TBV DATA_ENCRYPTION_KEY v<n>", with the version and the date created;
   - **one offline copy**: printed (base64 and a QR code), sealed in an envelope signed across the flap, in the store's safe or the owner's bank locker.

   Never in Atlas, in the repo, in a chat, in an email, in CI, or on the same disk as a backup export.
2. **Keep every retired version** for as long as a backup made under it exists: **13 months** after the rotation that retired it (12 monthly snapshots + margin). Restoring an old snapshot needs the key it was written with, then `npm run db:rotate-data-key` brings it forward (key-rotation.md §2). Label retired items "RETIRED <date>, keep until <date + 13 months>".
3. **Check it twice a year,** together with the restore drill: the drill's verify step uses the password-manager copy, and someone checks the envelope's seal.
4. `HASH_PEPPER` gets the same treatment (password-manager item + offline copy). Lose it and every password must be set again (B8 pepper, D-358), and rate-limit and email-log hashes start over.

## 8. Audit log retention

- **Two years** (`AUDIT_RETENTION_DAYS = 730` in `src/models/AuditLog.ts`, D-350): long enough for a disputed refund, a staff investigation or a tax query; short enough not to keep a record of every sign-in forever.
- **TTL index on `at`** (`expireAfterSeconds: 63 072 000`), built by `npm run db:indexes`. The database's TTL monitor deletes old rows (within about a minute of expiry); `bv_app` can't.
- Snapshots keep removed rows for up to 12 more months (§5).
- Financial records (orders, bookings, payments, receipts) are **not** under this TTL: they follow `settings.privacy.financialRetentionYears` (default 8, D-295).
- To change the period: edit the constant, run `npm run db:indexes -- --dry-run` to see the index change, then `npm run db:indexes` in the deploy step.

## 9. Checklist

| # | Step | Done (date, who) |
|---|---|---|
| 1 | Dedicated project + M10+ cluster in ap-south-1; project access = owner + developer with MFA (§1) | |
| 2 | Database auditing + activity alerts on (§1) | |
| 3 | No `0.0.0.0/0`; private endpoint/peering or fixed egress IPs only (§2) | |
| 4 | Custom roles `bv_app`, `bv_migrate` from `npm run db:roles`; users `bv_app`, `bv_migrate`, `bv_reports` restricted to the cluster (§3) | |
| 5 | `MONGODB_URI` (bv_app, SCRAM-SHA-256) in Vercel; `MONGODB_MIGRATE_URI` only in the CI deploy environment (§3) | |
| 6 | Minimum TLS 1.2; encryption at rest confirmed (customer KMS recommended) (§4) | |
| 7 | Continuous backup, 7-day PITR, daily 7 d / weekly 4 w / monthly 12 m (§5) | |
| 8 | Backup Compliance Policy (§5) | |
| 9 | Atlas restore drill into `tbv-drill`, logged in §6 | |
| 10 | `DATA_ENCRYPTION_KEY` and `HASH_PEPPER` in the password manager + sealed offline copy (§7) | |
| 11 | `npm run db:indexes` run as `bv_migrate` (audit TTL, validators) (§8) | |
| 12 | First production request after deploy: no `db.privileged_user` in the logs (monitoring.md) | |
