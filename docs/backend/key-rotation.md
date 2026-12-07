# Key rotation (B8)

How to replace each secret, what users notice, and how to check it worked. Routine rotation: `AUTH_SECRET` and `DATA_ENCRYPTION_KEY` once a year and whenever someone with access to them leaves. After a leak: runbooks.md §2. Decision D-353.

All secrets live in Vercel › Project › Settings › Environment Variables (Production, **Sensitive**), plus the password manager and its offline copy for the two that protect stored data (database-hardening.md §7). A changed variable takes effect only on a **new deployment**: redeploy after every change (Deployments › … › Redeploy, "use existing build cache" is fine).

Generate any secret with `openssl rand -base64 32`.

## 1. `AUTH_SECRET`: signs everyone out

Encrypts the Auth.js session cookie (`__Host-tbv.session`). Sessions are also checked against `AuthSession` rows on every request (security.md §10), so a cookie made with the old secret simply stops decrypting.

**Effect:**
- Every Admin and Staff member is signed out on their next request and signs in again. Their passwords don't change.
- A step-up in progress has to be repeated.
- Unchanged: kiosks (their `tbv_device` token is checked in the database, not encrypted with this secret), invite and reset links (hashed tokens in the database), emailed document links (`DATA_ENCRYPTION_KEY`).

**Steps** (a quiet hour, e.g. before opening; tell staff they'll need to sign in again):
1. Generate the new value; put it in Vercel as `AUTH_SECRET`; redeploy.
2. Revoke the old sessions' rows too, so the devices list is clean and nothing minted with the old secret can be revived:
   ```sh
   MONGODB_URI=<bv_app URI> npm run auth:revoke-sessions
   # {"users":12,"revoked":7}; audited as session.revoke, reason "incident"
   ```
3. **Check:**
   - an old browser tab answers 401 and lands on the sign-in page;
   - a fresh sign-in works;
   - `GET /api/audit?action=session.revoke` shows the run;
   - no `auth.error` lines in the logs.
4. Update the password-manager item. The old value has no further use: delete it.

## 2. `DATA_ENCRYPTION_KEY`: re-encrypt v1 → v2 with a resumable job

**What the key protects:**
- Customer phone, email, address and ID-proof storage keys (AES-256-GCM, `customer:<id>:<field>` as AAD);
- wishlist phones;
- the blind indexes used to search them (HMAC);
- the signature on emailed document links.

Encryption and indexing use separate HKDF subkeys of the key, per version (`tbv/enc/v<n>`, `tbv/index/v<n>`).

**How rotation works** (`src/server/crypto.ts`, `src/server/key-rotation.ts`, tested in b8-security › "DATA_ENCRYPTION_KEY rotation"):
- **Ciphertexts say their version:** `v1.<iv>.<tag>.<ciphertext>`, `v2.…`.
- **The current key seals everything new:**
  - `DATA_ENCRYPTION_KEY` = the current key;
  - `DATA_ENCRYPTION_KEY_VERSION` = its number (default 1);
  - `DATA_ENCRYPTION_KEY_PREVIOUS` = the key before it, and only that one.
- **During the window both keys work:** reads open either version, searches match an index made with either key (`$in`), and links signed with the previous key still open.
- **`npm run db:rotate-data-key`** walks every customer and wishlist:
  - it re-seals what is on the old key and rewrites indexes under the new one;
  - each record is one atomic update guarded on the values it read, so a concurrent edit wins and that record is retried next run;
  - it is resumable: stop it at any point and run it again, and finished records are no-ops;
  - it exits 1 until nothing is left on the old key.
- **Production refuses a bad configuration:** a previous key equal to the current one, or a previous key without a version ≥ 2 (`env.ts`).

**Steps:**
1. **Prepare.**
   - Generate the new key.
   - Put it in the password manager as "TBV DATA_ENCRYPTION_KEY v2", next to v1, which stays: it's needed to restore backups made before today (database-hardening.md §7).
   - Make the sealed offline copy of v2.
2. **Deploy both keys.** In Vercel, set:
   - `DATA_ENCRYPTION_KEY` = the **new** key;
   - `DATA_ENCRYPTION_KEY_VERSION` = `2`;
   - `DATA_ENCRYPTION_KEY_PREVIOUS` = the **old** key.

   Redeploy. Nothing changes for users. New and edited customers are sealed with v2 from now on.
3. **Count:**
   ```sh
   MONGODB_URI=<bv_app URI> DATA_ENCRYPTION_KEY=<new> DATA_ENCRYPTION_KEY_VERSION=2 DATA_ENCRYPTION_KEY_PREVIOUS=<old> \
     npm run db:rotate-data-key -- --dry-run
   # {"dryRun":true,"keyVersion":2,"scanned":…,"rotated":<to do>,…}
   ```
4. **Run** the same command without `--dry-run`. It prints a JSON report, and you can repeat until:
   - `"remaining":0`, `"failed":0` and `"changedMeanwhile":0`, exit code 0;
   - `changedMeanwhile` > 0 means someone edited a record mid-run: run again;
   - `failed` > 0 means a value opened with neither key: the job names the collection and id and leaves it untouched. Investigate before going on (a value written with a third, unknown key, or damaged data).
5. **Check:**
   - `npm run db:verify-restore` with the new key only (unset `DATA_ENCRYPTION_KEY_PREVIOUS` for the command) shows "encrypted values open … 0 failed";
   - a customer search by phone and by email works on the POS.
6. **Retire the old key** after the emailed-document links signed with it have expired (7 days, `DOCUMENT_LINK_TTL_MS`), or right away after a leak:
   - delete `DATA_ENCRYPTION_KEY_PREVIOUS` in Vercel and redeploy;
   - mark the old password-manager item "RETIRED <date>, keep until <date + 13 months>".

   Old links then answer 404, and the customer asks for the document again.
7. **Next time:** the same steps with version 3 and v2 as the previous key. Run step 4 to the end first. Only one previous key is ever read.

**Rollback:**
- During steps 2–4, setting the old values back is safe *only if no record has been written under v2 yet*.
- Otherwise keep v2 current and fix forward: v2 data can't be read with v1 alone (tested). `pii.decrypt_failed` in the logs (alert A9) means a key is missing.

**Restoring a backup older than the rotation:**
1. Restore it into the drill cluster.
2. Set the key it was written with as `DATA_ENCRYPTION_KEY_PREVIOUS` (and the current key as current).
3. Run `npm run db:rotate-data-key` there before using it.

## 3. The other secrets

| Secret | Rotate how | What users notice |
|---|---|---|
| `HASH_PEPPER` | New value in Vercel, redeploy. **Only after a leak** (runbooks.md §2): it is the password pepper (D-358), so every password stops working and everyone uses "Forgot password" | Everyone sets a new password. Rate-limit windows restart; new-device sign-in emails go out once; pairing codes in flight stop working |
| `CRON_SECRET` | New value in Vercel; Vercel Cron sends the new one after the redeploy. Update any external trigger | None |
| `RESEND_API_KEY` | Resend › API Keys › create (sending access, this domain only) → Vercel → redeploy → delete the old key in Resend | None |
| `WHATSAPP_ACCESS_TOKEN` | Meta Business › System Users › generate a new permanent token (`whatsapp_business_messaging` + `whatsapp_business_management`) → Vercel → redeploy → revoke the old one | Messages sent in between fail with 190 and are resent from Admin › Messages |
| `WHATSAPP_APP_SECRET` | Meta app › App settings › Basic › Reset app secret → Vercel → redeploy | Webhooks signed with the old secret get 401 until the deploy; Meta retries them for up to 7 days |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | New random value → Vercel → redeploy → Meta app › WhatsApp › Configuration › edit the webhook with the new token | None (only used when Meta re-verifies the URL) |
| `CLOUDINARY_API_SECRET` (with its `CLOUDINARY_API_KEY`) | Cloudinary › Settings › API Keys › generate a second key pair → Vercel → redeploy → deactivate, then delete, the old pair (D-378) | Upload forms signed in the last minutes fail; staff add the photo again |
| `bv_app` password | Atlas › Database Access › bv_app › Edit password → Vercel `MONGODB_URI` → redeploy straight away (requests fail between the two). For no gap: create `bv_app2` with the same role, switch the URI, then delete `bv_app` | A minute of errors without the two-user swap |
| `bv_migrate`, `bv_reports` passwords | Atlas › Edit password → the CI environment secret / password manager | None |
| `SETUP_TOKEN` | Unset it once the first Admin exists (setup is then closed for good) | None |
