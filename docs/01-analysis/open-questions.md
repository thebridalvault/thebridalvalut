# Open Questions

> **Backend questions (hosting, storage, PDFs, email, auth) moved to [docs/backend/open-questions.md](../backend/open-questions.md) (D-229, 2026-11-17).** Business-rule defaults here still apply.

Each question has a **default already used** in these documents, so work continues. Changing a default only changes config or a contained piece of logic, unless the Impact column says otherwise. Values marked *configurable* live in `StoreSettings`.

## Blockers (inputs missing)
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-01 | Where is the Phase 1 code (`src/models`, `src/validators`, `src/lib`)? | Audit done against the spec. Findings tagged "Unverified". | Provide the code and re-run the checklist in schema-gaps §6 | **High.** Field names, the status enum and window placement may differ. | Phase 2 start |
| OQ-02 | Where are `colour-system.md`, `motion-system.md`, `tokens.css`, `motion.ts`, `Button.tsx`? | Design brief written by role, names TBD | Provide the files | Medium. Fill the TBD cells. No structural change. | Phase 2 start |

## Money and tax (nothing assumed, all configurable)
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-03 | Currency? | *configurable*: ISO 4217 code + minor digits in settings. Set at `/setup` follow-up. | Hard-code one currency | Low | 4 |
| OQ-04 | Tax: inclusive or exclusive, single or multiple rates, different rates for rentals vs sales? | *configurable*: `mode` + list of rates. Each product picks a rate (default rate otherwise). | Single global rate | Medium (invoice layout) | 4 |
| OQ-05 | Payment methods accepted? | *configurable* list of labels (e.g. "Cash", "Card"). No gateway integration. | Integrated card terminal or gateway | High if a gateway is wanted | 5 |
| OQ-06 | Deposit rule? | *configurable*: `flat` / `percent` of rental / `per_product` (product override wins) | Fixed per category | Low | 4 |
| OQ-09 | Late fee rule and grace days? | *configurable*: `per_day_flat` or `per_day_percent` of the rental price, `graceDays=0`. Charged **per returned line** (D-147); Admin can change or waive it with a reason | Flat one-off fee | Low | 7 |
| OQ-14 | Minimum advance at rental booking? | *configurable* `rental.minAdvanceBp=0` (any amount, including 0; D-123). Editable in Settings › Rental rules since Phase 8c (D-197); checkout offers Full rent / Advance / Nothing now (D-194). | Fixed % required | Low | 6 |
| OQ-36 | Can sales be part-paid (layaway)? | **No.** Sales must be paid in full at checkout. | Allow balance on sales | Medium (order status rules) | 5 |
| OQ-37 | Rental price per rental or per day? | Per product: `rentalPriceUnit = per_rental \| per_day` | One global unit | Low | 3 |
| OQ-41 | Invoice number format and yearly reset? | `{prefix}-{YYYY}-{000001}`, counter resets each year, prefix *configurable* | Continuous counter, no year | Low | 5 |

## Rental policy
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-10 | Default cleaning buffer? | **2 days** (derived from "5-day rental blocks 7 days"), *configurable*, per-product override | Per-category buffer | Low | 3 |
| OQ-17 | Cancellation refund policy? | Staff choose refund amounts manually, capped at amount paid. No automatic tiers. | Tiered by days before start (configurable) | Medium | 7 |
| OQ-19 | Price for extension or date edit? | Extension: snapshot daily rate × extra days (per-rental items: pro-rata of snapshot). Date edit on reserved: re-quoted at the snapshot price. | Current list price | Low | 7 |
| OQ-20 | Allow early pickup? | `rental.earlyPickupDays=0` (pickup on or after the start date), in StoreSettings since Phase 7 but not yet on the Settings tab (D-143). | Allow N days early | Low | 7 |
| OQ-21 | Can late and damage fees be netted from the deposit? | **Yes**, the refund suggestion = held − fees. Since D-196 unpaid rent is netted too, before the fees | Collect fees separately, refund deposit in full | Low | 7 |
| OQ-22 | Refund unused days on early return? | **No** | Pro-rata refund | Low | 7 |
| OQ-23 | Lost item charge? | Deposit forfeited + optional replacement charge entered by staff | Product-level replacement value | Low | 7 |
| OQ-25 | Count closure days (holidays) in rental days? | Calendar days, no closures | Store closure calendar | Medium | 10+ |
| OQ-43 | Customer ID check at pickup? | ~~Optional checklist item~~ → **Required confirmation** at pickup since Phase 7 (D-145); ID proofs can be uploaded to the customer, stored privately (D-153) | Mandatory ID field on Customer | Low | 7 |

## Roles and access
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-07 | Shared POS terminal: quick staff switch by PIN? | **No.** Each staff member signs in. Sign out on shift change. | PIN switch on a signed-in terminal | Medium (auth) | 2 |
| OQ-08 | Self-service "forgot password"? | ~~No~~ → **Yes** since Phase 2b (D-56). Admins can still send a reset link. | Admin-only reset | Low | 2 |
| OQ-15 | Staff discount limit? | *configurable* `staffMaxDiscountPercent=0` (no staff discounts) | Free discounts | Low | 5 |
| OQ-16 | Can Staff refund a sale? | **No**, Admin only | Staff up to a limit | Low | 5 |
| OQ-18 | Can Staff see money totals (dashboard, reports)? | **No.** Staff see counts only, and their own orders. | Full visibility | Low | 9 |
| — | Invite link expiry | 72 h, *configurable* | 24 h / 7 days | Low | 2 |

## Kiosk and wishlist
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-11 | Kiosk shows prices? | **Yes**, sale price and "rental from" price. Per-product `showOnKiosk` toggle. Phase 8: a store-wide `kiosk.showPrices` switch hides them all (D-169). | Hide all prices | Low | 8 |
| OQ-12 | What does the kiosk collect? | ~~Optional first name + optional event date. No phone or email.~~ Phase 8 brief: optional event date and notes per item. **Phase 8b (owner): name and mobile are required** (D-184), so staff can find the list in the POS queue. No email. | Phone number to link Customer | Medium (privacy) | 8 |
| OQ-13 | Wishlist lifetime? | 24 h, *configurable* | Until end of day | Low | 8 |
| OQ-44 | Kiosk idle reset timeout? | ~~90 s~~ **60 s** idle (Phase 8 brief, configurable 30–600 s) → "Still browsing?" → reset after 10 s (D-175) | Longer / no reset | Low | 8 |
| — | Kiosk shows date availability? | ~~No (D-25).~~ Phase 8 brief: **yes, read-only, yes/no only** ("Check my wedding date", D-166). No bookings or other dates exposed; nothing is held. | Hide it | Medium (API exposure) | 8 |

## Platform and hardware
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-29 | Image storage? | Object storage behind an `ImageStore` interface (provider TBD: S3, Cloudinary, Vercel Blob; **Cloudinary**, D-378) | Store in MongoDB GridFS | Medium | 3 |
| OQ-30 | Hosting: serverless (Vercel) or Node server? | Serverless-compatible, Atlas replica set. ~~jsPDF for PDFs (D-24)~~ Phase 9 brief: invoices are print-ready HTML/CSS for headless Chrome (D-199); the browser's Print works today. **Still open:** where the PDF renderer runs (Node server, or a serverless Chromium such as `@sparticuz/chromium`, or a PDF API) | Node server + Puppeteer | **Architecture**: Puppeteer on serverless is heavy | 9 |
| OQ-31 | Receipt printer: thermal (80 mm) or A4? | **Both** since Phase 9 (brief): A4 and an 80 mm roll, chosen per print; the POS remembers its paper per terminal (D-199). Browser print, no ESC/POS | Thermal ESC/POS driver | Medium | 9 |
| OQ-32 | Label stock / printer? | A4 label sheet PDF, layout *configurable* | Dedicated label printer (e.g. 50×25 mm roll) | Low | 3 |
| OQ-33 | One store or several? | **Single store** | Multi-store (storeId on every doc) | **Architecture** if yes | 2 |
| OQ-40 | Languages / locale? | Single language (English), locale-aware number and date formatting from settings | i18n framework | Medium | 2 |
| OQ-39 | Data retention / privacy rules for customer data? | Keep indefinitely. Admin can anonymise (DELETE customer). | Retention period + auto-purge | Medium | 9 |

## Product and catalogue
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-34 | Customer fields (measurements, ID number, event date)? | Name, phone, email, notes, plus whatever `Customer.ts` already has | Measurements module | Medium | 5 |
| OQ-38 | Group size variants of one dress style? | Each physical dress is its own product (`tracking=unique`). Optional `styleCode` text for grouping. | Parent style + variants model | Medium | 3 |
| OQ-42 | Sale returns (customer brings back a bought item)? | Admin refund only, with optional restock toggle | Full returns workflow | Low | 9 |
| OQ-35 | Which emails? | ~~No reminders in v1.~~ Phase 9 brief: booking confirmation, pickup reminder (2 days before), return reminder (day before), overdue notice, thank you + review request, invoice/receipt, cancellation, staff invite, password reset (D-200). Schedule default: one daily run at 09:00 store time, each once per booking | No reminders | Low | 9 |

## Design
| ID | Question | Default in use | Alternative | Impact | Needed by |
|---|---|---|---|---|---|
| OQ-24 | Audible scan feedback? | ~~Off~~ → **On** by default since Phase 5 (D-130), mute per terminal in the POS top strip | Always on | Low | 5 |
| OQ-26 | Final fonts? | Serif display + sans UI with tabular numerals (candidates: Cormorant Garamond or Playfair Display + Inter) | Single family | Low | 2 |
| OQ-27 | POS shortcut map? | F2 search, F4 checkout, Esc, `/` | Custom map | Low | 5 |
| OQ-28 | Do the final tokens include success and warning roles? | If not, use icon + text + black/cherry. Don't extend the palette. | Add state colours (requires changing the FINAL system, owner decision) | Low | 2 |
