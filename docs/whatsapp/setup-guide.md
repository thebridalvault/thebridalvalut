# WhatsApp setup guide

This guide gets The Bridal Vault sending bills and reminders on WhatsApp. It is written for someone doing it for the first time. Set aside an afternoon, plus a day or two of waiting for Meta to verify the business and approve the templates.

You will need:

- the company's legal documents for business verification
- a phone number that is **not** already a WhatsApp account
- access to the Vercel project
- someone who can run `npm` commands. Steps 5 and 9 can also be done by hand.

Meta renames its menus from time to time. If a label here doesn't match, look for the nearest equivalent.

---

## 1. Meta Business account and verification

1. Go to **business.facebook.com** and sign in with the owner's Facebook account. Create a business portfolio named after the company, if you don't have one.
2. Go to **Settings › Business info** and fill in the legal name, address, phone and website exactly as they appear on your documents.
3. Go to **Settings › Security centre › Business verification** and click **Start verification**. Upload what it asks for, for example a GST certificate or a utility bill in the company's name.
4. Wait. Meta usually takes 1 to 5 working days. You can do steps 2 to 5 meanwhile, but you can only message a limited number of customers per day until verification is complete.

## 2. A Meta app and the WhatsApp Business Account

1. Go to **developers.facebook.com › My apps › Create app**, choose **Business**, and link it to your business portfolio.
2. On the app's dashboard, find **WhatsApp** and click **Set up**. Meta creates a **WhatsApp Business Account (WABA)** and gives you a test number.
3. Note these two values:
   - **App ID**: at the top of the app dashboard. This is `WHATSAPP_APP_ID`.
   - **App secret**: under **App settings › Basic** (click Show). This is `WHATSAPP_APP_SECRET`. Treat it like a password.

## 3. Add and verify the business phone number

1. Go to **WhatsApp › API Setup** (or WhatsApp Manager › Phone numbers) and click **Add phone number**.
2. Fill in two things:
   - **Display name:** the shop's name as customers know it. Meta reviews it, and it must match your business.
   - **Number:** the shop's number, with its country code.
3. Verify the number with the code Meta sends by SMS or voice call.
4. Note these two values:
   - **Phone number ID**: the long number under the phone number, not the phone number itself. This is `WHATSAPP_PHONE_NUMBER_ID`.
   - **WhatsApp Business Account ID**: on the same page. This is `WHATSAPP_BUSINESS_ACCOUNT_ID`.
5. Add a payment method under **WhatsApp Manager › Settings › Payment methods**. Meta charges per delivered message (see "Costs" below).

## 4. A system user and a permanent access token

The token on the API Setup page expires in 24 hours. The app needs a permanent one.

1. Go to **business.facebook.com › Settings › Users › System users › Add**. Name it, for example, `bridal-vault-server`, with the **Admin** role.
2. Click **Assign assets** and give it two things:
   - your **app**, with full control
   - your **WhatsApp account**, with full control
3. Click **Generate new token** and choose your app.
   - **Expiry:** Never.
   - **Permissions:** `whatsapp_business_messaging` and `whatsapp_business_management`.
4. Copy the token. This is `WHATSAPP_ACCESS_TOKEN`. Meta shows it only once, so store it in your password manager.

## 5. Put the values in Vercel

1. In Vercel, go to the **Project › Settings › Environment Variables**.
2. Add the variables in this table for **Production**, and mark the secret ones **Sensitive**:

   | Variable | Value |
   |---|---|
   | `WHATSAPP_ACCESS_TOKEN` | from step 4 (Sensitive) |
   | `WHATSAPP_PHONE_NUMBER_ID` | from step 3 |
   | `WHATSAPP_BUSINESS_ACCOUNT_ID` | from step 3 |
   | `WHATSAPP_APP_ID` | from step 2 |
   | `WHATSAPP_APP_SECRET` | from step 2 (Sensitive) |
   | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | a new random value, 32+ characters: `openssl rand -base64 32` (Sensitive) |
   | `WHATSAPP_GRAPH_API_VERSION` | `v27.0` |
   | `NOTIFICATIONS_PROVIDER` | `meta` |

3. For **Preview** (staging), use the same values plus `WHATSAPP_TEST_ALLOWLIST`: your own mobile numbers in E.164 form, comma-separated, for example `+919820000000`. Staging can message only those numbers, so a copy of real data never reaches a customer.
4. Redeploy.

## 6. The webhook

The webhook is how the app learns that a message was delivered or read, or failed, and that a customer replied STOP.

1. In the Meta app, go to **WhatsApp › Configuration › Webhook › Edit**.
   - **Callback URL:** `https://<your POS domain>/api/webhooks/whatsapp`
   - **Verify token:** the same `WHATSAPP_WEBHOOK_VERIFY_TOKEN` you set in Vercel.
2. Click **Verify and save**. Meta calls the URL, and the app answers only if the token matches.
3. Under **Webhook fields**, subscribe to these two fields:
   - **messages**: delivery statuses and customer replies.
   - **message_template_status_update**: template approvals and pauses, shown in Settings › WhatsApp.
4. Every call Meta makes is signed with your app secret. The app rejects anything unsigned or wrongly signed (401).

## 7. Schedule the two jobs (external scheduler)

The store's Vercel plan runs only one cron job a day, so a free external scheduler calls the app instead. These steps use cron-job.org.

1. Create an account at **cron-job.org**.
2. Create job one:
   - **Title:** "Bridal Vault: send WhatsApp messages"
   - **URL:** `https://<your POS domain>/api/cron/notifications`
   - **Schedule:** every 5 minutes
   - **Request method:** POST
   - **Headers:** add `Authorization` with the value `Bearer <your CRON_SECRET>`
   - **Notifications:** turn on "notify me when the job fails"
3. Create job two:
   - **Title:** "Bridal Vault: WhatsApp reminders"
   - **URL:** `https://<your POS domain>/api/cron/reminders`
   - **Schedule:** every hour, at minute 0
   - **Method and header:** the same as job one
4. Run each job once by hand. Each should answer **200**; a **401** means the secret is wrong.

The existing Vercel daily job also creates reminders and sends what is due, so if cron-job.org stops, messages still go out once a day. The monitoring alert in `docs/backend/monitoring.md` A12 tells you if that happens.

## 8. Submit the templates and wait for approval

Do this once, and again whenever the store's name or a template's wording changes.

```bash
npm run whatsapp:templates                                         # check the text first (prints, sends nothing)
npm run whatsapp:templates -- --submit --store "The Bridal Vault"
npm run whatsapp:templates -- --status                             # later: APPROVED / PENDING / REJECTED
```

To do it by hand instead, follow [templates.md](templates.md) › "By hand in WhatsApp Manager".

Meta usually decides within minutes, and at most within 24 hours. All eight must show **APPROVED** and **UTILITY**:

- If Meta moved one to **Marketing**, reword it to be plainly about the customer's booking and submit it again.
- If it was rejected, the reason shows in WhatsApp Manager and in Settings › WhatsApp.

## 9. Test on staging, then turn it on

1. On **staging**, with your number on `WHATSAPP_TEST_ALLOWLIST`, add your own mobile number to your staff account.
2. Go to **Settings › WhatsApp**:
   - Check the country (IN), the phone number shown in messages, and the reminder times.
   - Turn on **Send customer messages on WhatsApp** and save. It asks for your password.
   - Click **Send a test message to my number**. It should arrive within seconds.
3. Make a test customer with your number. At the till, tick **Send bill and reminders on WhatsApp** and complete a rental. Then check:
   - The confirmation shows "Sent… / Delivered… / Read…".
   - The PDF arrives, and its amounts match the printed bill.
4. Two things couldn't be confirmed from Meta's documents. Check them now:
   - **The PDF's name.** If it arrives as just "document", set `WHATSAPP_DOCUMENT_FILENAME=true`, redeploy and try again. If the send then fails, set it back to `false`.
   - **Our tracking reference.** Look for a `400` with code `100` mentioning `biz_opaque_callback_data` in Messages. If you see one, set `WHATSAPP_CALLBACK_DATA=false`.
5. Reply **STOP** to the message. The customer page should show WhatsApp as off, with "The customer replied STOP".
6. In **production**, turn on WhatsApp in Settings once the templates are approved. Staff then ask each customer at the till before ticking the box.

## Costs

- Meta bills each **delivered** template message, by category (utility) and the customer's country. Rates change at the start of a quarter; see Meta's pricing page.
- Since 1 October 2026, utility messages are billed even when the customer has just written to you.
- The admin's **Messages** page shows each month's messages by type and how many Meta reported as billable.
- To send fewer messages, change these in Settings › WhatsApp:
  - fewer overdue reminders
  - 0 days before pickup or return, which sends on the morning of the day instead of the day before

## When something goes wrong

| What you see | What to do |
|---|---|
| Failed: "WhatsApp isn't set up on this server yet" | The variables in step 5 are missing. Add them and redeploy. |
| Failed: "The WhatsApp access token needs attention" (190) | The token was revoked or expired. Make a new one (step 4), update Vercel and redeploy. |
| Failed: "template isn't approved in this language" (132001) | The template is still pending or was rejected, or the language isn't approved. Check step 8. |
| Not sent: no WhatsApp consent | The customer hasn't agreed. Ask, then tick the box at the till or on their page, and use Resend. |
| Failed: "This number isn't on WhatsApp" (131026) | Check the number with the customer and update it. Turning WhatsApp on again clears the "unreachable" flag. |
| Nothing moves past "Sent" | The webhook isn't set up. Repeat step 6, and check that both fields are subscribed. |
| Messages only go out once a day | The external scheduler stopped. Check cron-job.org (step 7). |
