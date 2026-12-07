# WhatsApp message templates

These are the eight customer messages, with the exact text to submit to Meta. The source of truth is [`src/lib/notifications/templates.ts`](../../src/lib/notifications/templates.ts). `npm run whatsapp:templates` prints and submits the text from that file, and `templates.test.ts` checks it against the rules below.

## Rules

Meta's rules were checked on 2026-12-04; the plan lists the sources.

- **Category.** Every template is **UTILITY**. Each is about one booking or order the customer made, and none contains offers or "shop now" wording.
  - Since 9 April 2025, Meta approves a template that reads as promotional as MARKETING instead.
  - Since 1 October 2026, utility messages are billed even inside the 24-hour customer-service window.
- **Template names.** Lowercase letters, digits and `_`. The same name is used once per language.
- **Variables.**
  - Positional `{{1}}…{{n}}`, each used once, in order.
  - No variable at the very start or very end of the body (error 2388299), and never two side by side.
  - Every variable has a sample value.
- **Body length.** At most 1,024 characters. The footer is at most 60.
- **Values at send time.** The app flattens line breaks, tabs and runs of spaces, and cuts any value longer than 60 characters. Long item lists are summarised, for example "Ivory lace gown, Pearl tiara and 2 more".
- **Store name.** The text is fixed into each template when you submit it. The default is "The Bridal Vault"; pass `--store "Your name"` to change it. If the store name changes later, submit new templates.
- **Footer.** Every template ends with the footer `Reply STOP to stop these messages`.
- **Header.** Three templates have a **DOCUMENT** header, which is the PDF: `bv_rental_bill`, `bv_sale_bill` and `bv_return_completed`. Submitting one needs a sample file; the script uploads a one-page sample bill.

## Languages

`en` ships. Settings › WhatsApp can also offer `en_US`, `en_GB`, `hi`, `ml` and `ta`; these codes were checked against Meta's supported-languages list.

To add a language:

1. Add its text to `body` in `templates.ts`, with the same variables in the same order.
2. Run `npm run whatsapp:templates -- --submit --languages hi`.
3. Tick the language in Settings › WhatsApp.

A customer gets the store's default language.

## The templates

Amounts are formatted in the store's currency and locale, and days in the store's timezone (`src/lib/billing.ts`). The amounts are worked out when the message is sent, from the same records as the PDF.

### `bv_rental_bill`: after a rental checkout (header: the bill PDF)

```
Hi {{1}}, thank you for choosing The Bridal Vault. Your booking {{2}} is confirmed.

Items: {{3}}
Pickup: {{4}}
Return by: {{5}}
Total: {{6}}
Paid: {{7}}
Balance due: {{8}}
Refundable security deposit: {{9}}

Late returns are charged {{10}} per day. Your bill is attached.
```

| Variable | Value | Sample |
|---|---|---|
| `{{1}}` | Customer's first name | Ananya |
| `{{2}}` | Booking number | BK-2026-000142 |
| `{{3}}` | Items, summarised | Ivory lace gown, Pearl tiara and 2 more |
| `{{4}}` | First pickup day | 12 Dec 2026 |
| `{{5}}` | Last return day | 15 Dec 2026 |
| `{{6}}` | Total | ₹25,000.00 |
| `{{7}}` | Paid | ₹10,000.00 |
| `{{8}}` | Balance due | ₹15,000.00 |
| `{{9}}` | Deposit | ₹20,000.00 |
| `{{10}}` | Late fee per day | ₹500.00 |

The PDF is the full rental invoice. While nothing has been paid it is a booking slip (D-192).

### `bv_sale_bill`: after a sale (header: the invoice PDF)

```
Hi {{1}}, thank you for shopping at The Bridal Vault. Order {{2}}.

Total: {{3}}
Paid: {{4}}

Your bill is attached.
```

The variables are the first name, the invoice number, the total and the amount paid.

### `bv_pickup_reminder`: N days before pickup (default 1, at 10:00)

```
Hi {{1}}, your booking {{2}} is ready for pickup on {{3}}.

Items: {{4}}
Balance due: {{5}}

Please bring your ID proof.
```

### `bv_return_reminder`: N days before the return day (default 1, at 10:00)

```
Hi {{1}}, your rental {{2}} is due back on {{3}}.

Balance due: {{4}}
Late returns are charged {{5}} per day.

Your refundable deposit of {{6}} is returned after inspection.
```

### `bv_overdue_reminder`: after the due day

By default it goes daily for 7 days, then every 3 days, 10 at most.

```
Hi {{1}}, your rental {{2}} was due on {{3}} and is now {{4}} days late.

Late fee: {{5}} per day
Late fees so far: {{6}}
Total due now: {{7}}

Please return the items soon or call us on {{8}} for help.
```

How the values are worked out:

- `{{4}}` is the number of whole store days late.
- `{{6}}` is the late fee for the days late, after any grace days, on the items still out.
- `{{7}}` is the balance due plus `{{6}}`.
- `{{8}}` is Settings › WhatsApp › phone number, or the store phone if that is empty.

### `bv_payment_received`: a payment on a booking, or money taken at pickup

```
Hi {{1}}, we have received {{2}} for booking {{3}} on {{4}}.

Balance due: {{5}}

Thank you.
```

`{{2}}` is everything taken on one receipt, so rent and deposit taken at pickup arrive as one message. `{{5}}` is the balance right after this payment.

### `bv_return_completed`: everything is back (header: the final bill PDF)

```
Hi {{1}}, thank you for returning booking {{2}}.

Late fees: {{3}}
Damage charges: {{4}}
Deposit refunded: {{5}}
Final balance: {{6}}

Your final bill is attached.
```

### `bv_booking_cancelled`: a booking is cancelled, or its bill is voided

```
Hi {{1}}, your booking {{2}} has been cancelled.

Refund: {{3}}

If this is unexpected, please call us on {{4}} for help.
```

`{{3}}` is the money given back with the cancellation: refunds and deposit refunds, not deposit offsets.

## Submitting

### With the script

```bash
npm run whatsapp:templates                                         # dry run: prints every request body
npm run whatsapp:templates -- --submit --store "The Bridal Vault"  # creates them (UTILITY)
npm run whatsapp:templates -- --status                             # Meta's status and category for each
```

It needs these variables: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID` and `WHATSAPP_APP_ID`. `WHATSAPP_APP_ID` is only needed for the sample PDF.

Templates with a DOCUMENT header get their sample through Meta's Resumable Upload API, in two calls:

1. `POST /{app-id}/uploads?file_name&file_length&file_type=application/pdf` starts a session.
2. `POST /upload:{session}` with `file_offset: 0` and the bytes returns `h`.

`h` becomes the template's `header_handle`. The create call is `POST /{waba-id}/message_templates` with `category: UTILITY`, `parameter_format: POSITIONAL`, the HEADER (DOCUMENT), the BODY with `example.body_text` and the FOOTER.

### By hand in WhatsApp Manager

1. Open business.facebook.com and go to **WhatsApp Manager › Message templates › Create template**.
2. Choose **Utility**, then **Default** (custom).
3. Enter the **name** and **language** exactly as above, for example `bv_rental_bill` and English (`en`).
4. Fill in the parts:
   - **Header:** for the three bills, choose **Document** and upload any small sample PDF. For the others, choose None.
   - **Body:** paste the text above. Use **Add variable** for each `{{n}}` rather than typing the braces, and keep them in order.
   - **Sample content:** enter the sample values from the tables above.
   - **Footer:** `Reply STOP to stop these messages`.
5. Submit. Check that Meta keeps the category as **Utility**; if it changes the category to Marketing, reword the body and submit it again.
6. Repeat for all eight templates.

## After review

- Meta's `message_template_status_update` webhook fills the template table in Settings › WhatsApp: approved, rejected, paused or disabled, with the reason.
- Only **APPROVED** templates can be sent.
- A paused or disabled template makes its messages fail with 132015 or 132016. They show as failed in Messages, with "Meta paused or rejected this message template".
- If you submitted a template under another name, map it in Settings › WhatsApp › Template names.
