# Screen Inventory

Every screen has a route, a role, endpoints ([api-contract.md](api-contract.md); served by mocks until the phase that builds the handler) and a build phase.

## 0. Route groups and middleware

```
src/app/
  (auth)/   login, setup, signup, accept-invite/[token], forgot-password,
            reset-password/[token], unauthorized   public, minimal layout
  (admin)/  admin/...                      Admin only, sidebar layout
  (pos)/    pos/...                        Staff + Admin, dense full-screen layout
  (kiosk)/  kiosk/...                      Paired device (Admin may preview)
  api/      route handlers                 see api-contract.md
  not-found.tsx
  proxy.ts  route guard (Next 16 name for middleware.ts, D-62)
```
Role home: Admin → `/admin`, Staff → `/pos`. `/` redirects there, or to `/login`.

Middleware order:
1. `/api/*` → pass through. Handlers enforce auth.
2. `/kiosk/*` (not `/kiosk/pair`) → device cookie or Admin session, otherwise `/kiosk/pair`.
3. `/admin/*` → Admin, otherwise `/login` or `/unauthorized`. Exception (D-140): `/admin/bookings/*` and `/admin/customers/*` also admit Staff.
4. `/pos/*` → Staff or Admin, otherwise `/login`.
5. `/login`, `/signup`, `/accept-invite/*` → if signed in, redirect to role home.
6. `/setup` → the page checks `needsSetup` and returns 404 after setup.

Modals P-02 (query param), P-10 and P-11 (intercepted routes) render over their parent screen. The P-08/09/10/11 routes redirect to P-07 when the booking status doesn't allow the action.

**State keys.** **E** empty · **L** loading · **X** error · **C** conflict · **O** offline. A dash means the state can't occur on that screen.
Every screen has an error state. Every POS screen shows the global `OfflineBanner`; on those screens **O** describes what's disabled.

## 1. Shared components (built in Phase 2 unless noted)
| Component | Used by | Notes |
|---|---|---|
| `Button` (existing `src/components/ui/Button.tsx`) | all | Don't fork it. Extend it through variants only. |
| `AppShell` (Admin sidebar / POS top bar / Kiosk chrome) | all | user menu calls `POST /api/auth/signout` |
| `DataTable` | Admin, POS lists | keyboard rows, sticky header, dense mode |
| `ScanInput` | P-01, P-08, P-09, AD-03 | keyboard-wedge capture, refocus guard, Enter-terminated |
| `MoneyDisplay` / `MoneyInput` | all money fields | minor units ↔ display using settings currency |
| `DateRangePicker` | P-01, P-03, P-10, P-12 | shows blocked days from availability |
| `AvailabilityBadge` | P-01, P-02, AD-04 | free / partly free / blocked |
| `ConflictDialog` | P-03, P-10, P-07, P-09 | renders `BOOKING_CONFLICT.details` |
| `PaymentPanel` | P-03, P-04, P-08, P-09, P-10, P-11 | method list from settings, split payments |
| `CustomerPicker` | P-03 | search + inline create |
| `StatusChip` | bookings, orders, products | |
| `OfflineBanner` | POS, Admin | polls `GET /api/health` |
| `Toast`, `ConfirmDialog`, `EmptyState`, `Skeleton` | all | |

## 2. Inventory

### Auth and system
| ID | Screen | Route | Role | Data it needs | API endpoints | Key components | States to design | Phase |
|---|---|---|---|---|---|---|---|---|
| A-01 | Login | `/login` | Public | — | `POST /api/auth/callback/credentials`, `GET /api/auth/session` | LoginForm, Button | L: submitting · X: bad credentials (generic), rate-limited · O: "No connection" | 2 |
| A-02 | First-run setup | `/setup` | Public (0 admins) | needsSetup | `GET /api/setup/status`, `POST /api/setup` | SetupForm (token, name, email, password) | L · X: bad token, validation · E: n/a → 404 once set up | 2 |
| A-03 | Accept invite | `/accept-invite/[token]` | Token holder | invite details | `GET /api/invites/[token]`, `POST /api/invites/[token]/accept` | name + password form, strength meter | L: checking link · X: expired, used, invalid, unreachable (each with a way forward) | 2 |
| A-04 | Forgot password | `/forgot-password` | Public | — | `POST /api/password-reset` | email form, "check your email" | L · X: rate limited (countdown), network · success is the same whether or not the email exists | 2 (D-56) |
| A-05 | Reset password | `/reset-password/[token]` | Token holder | token details | `GET /api/invites/[token]`, `POST /api/invites/[token]/accept` | password form, strength meter | L · X: expired, used, invalid · success → sign in | 2 |
| A-06 | How to get access | `/signup` | Public | — | — | info page (no public sign-up, D-58) | none | 2 |
| S-01 | Access denied (403) | `/unauthorized` | Any | session | `GET /api/auth/session` | AuthCard, Button | X only | 2 |
| S-02 | Not found | `not-found` | Any | session | `GET /api/auth/session` | EmptyState, Button | X only | 2 |

### Admin
| ID | Screen | Route | Role | Data it needs | API endpoints | Key components | States to design | Phase |
|---|---|---|---|---|---|---|---|---|
| AD-01 | Admin dashboard | `/admin` | Admin | KPIs, today/tomorrow schedule, needs attention, revenue series, recent bookings (D-77) | `GET /api/dashboard`, `GET /api/reports/revenue`, `GET /api/bookings`, `GET /api/bookings/[id]` | KpiCard, ScheduleCard, AttentionCard, RevenueChart (recharts), DataTable, BookingDrawer | E: quiet day · L: skeleton tiles · X · C: return-collision alert · O: stale-data banner | 4a (emails, deeper reports in 9) |
| AD-02 | Inventory list | `/admin/inventory` (`/admin/products` redirects, D-111) | Admin | products, filters, facets | `GET /api/products` (q on name/SKU/barcode, category, mode, status, size, colour, availableFrom/To), `GET /api/products/facets`, `POST /api/products/bulk` | DataTable / photo grid toggle, FilterBar, DateRangePicker modal, compact Checkbox selection (kept across pages), bulk bar, row Menu, DeactivateDialog, CategoryDialog | E: "Add your first product" / no match · L: skeleton, rows dimmed while paging · X · C: deactivate with upcoming bookings (second confirm, E19) · O: bulk actions disabled | 3 ✅ |
| AD-03 | New product | `/admin/inventory/new` | Admin | categories, settings (buffer, deposit rule, currency), facets | `POST /api/products`, `GET /api/products/by-barcode/[code]`, `POST /api/uploads/product-images`, `GET /api/settings` | ProductForm (Basics, Images, Pricing and deposit, Rental rules, Stock, Barcode; section nav with error counts), ImageUploader, MoneyInput with minor-unit hint, BarcodePreview (react-barcode), UnsavedChangesGuard | L: saving, uploading · X: validation (focus first field), server issues mapped to fields · C: duplicate SKU / barcode on the field · O: save and uploads disabled | 3 ✅ |
| AD-04 | Product detail / edit | `/admin/inventory/[id]?tab=overview\|availability\|history\|barcode`, `/admin/inventory/[id]/edit` | Admin | product, availability (7 months), booking history | `GET /api/products/[id]`, `PATCH /api/products/[id]`, `GET /api/products/[id]/availability`, `GET /api/bookings?productId&period`, `POST /api/products/bulk` | Tabs, ImageGallery, Facts, AvailabilityTimeline, BookingDrawer, DataTable ×2, BarcodePreview, ProductForm | L · X · C: stale version banner, stock below booked · E: no bookings, no photos · O: actions disabled · not found | 3 ✅ (audit tab later, AD-10) |
| AD-05 | Label printing | `/admin/inventory/labels?ids=` | Admin | selected products | `GET /api/products?ids`, `GET /api/products?q` | label stock radio (A4 24-up, 50 × 25 mm roll), product Combobox, copies Stepper, skip-used Stepper, price toggle, sheet preview with zoom, browser print (D-112) | E: none selected · L · X: products failed to load, some ids gone | 3 ✅ |
| AD-06 | Staff management | `/admin/staff` | Admin | users | `GET /api/users`, `POST /api/users`, `PATCH /api/users/[id]`, `POST /api/users/[id]/invite`, `DELETE /api/users/[id]/invite` | DataTable, row Menu, InviteModal (shows the link), RoleModal, ConfirmDialog | E: "Only you so far" · L · X: duplicate email · C: last-admin and self-change guards (D-81) · O: actions disabled | 4a |
| AD-07 | Kiosk devices | `/admin/devices` | Admin | devices | `GET /api/devices`, `POST /api/devices`, `DELETE /api/devices/[id]` | DataTable, PairingCodeDialog (large digits + countdown) | E: "No kiosks paired" · L · X | 8 |
| AD-08 | Store settings | `/admin/settings?tab=profile\|rental\|tax\|invoice\|categories\|emails` | Admin | settings, categories | `GET /api/settings`, `PATCH /api/settings`, `/api/categories` | Tabs, one form per tab, MoneyInput, PercentInput, Stepper, discard-changes guard | L · X: validation, currency locked, invoice number too low · C: stale version · O: save disabled | 4a |
| AD-09 | Reports | `/admin/reports` | Admin | report rows | `GET /api/reports/[report]` | report tabs, date range, DataTable, simple charts, CSV button | E: no data in range · L · X | revenue in 4a; the rest and CSV in 9 |
| AD-10 | Audit log | `/admin/audit` | Admin | audit entries | `GET /api/audit` | DataTable, filters, before/after diff viewer | E · L · X | 4 |
| AD-11 | Bookings | `/admin/bookings?tab&q&due&dates&from&to&view=list\|calendar\|timeline&cal=month\|week&span=2w\|6w\|3m&at` | Admin, Staff (D-140) | bookings, tab counts, calendar windows | `GET /api/bookings`, `GET /api/bookings/counts`, `GET /api/calendar` | Status Tabs with counts, FilterBar (search, due, date presets + range modal), SegmentedControl view switch, DataTable, BookingsCalendar (month/week), BookingsTimeline (virtualised, clash bands) | E: no bookings / nothing overdue / nothing this week / no match · L: skeleton, rows dimmed while switching · X · C: clash band + summary on the timeline · O: last loaded data | 4a, 7 ✅ |
| AD-11d | Booking detail (P-07 to P-11, D-141) | `/admin/bookings/[id]` | Admin, Staff | booking, payments, returns, audit, collisions, POS settings | `GET /api/bookings/[id]`, `PATCH /api/bookings/[id]`, `POST …/pickup`, `…/return`, `…/extend`, `…/cancel`, `…/complete`, `POST /api/orders/[id]/payments`, `POST /api/orders/[id]/refunds`, `POST /api/uploads/booking-photos`, `GET /api/settings/pos` | header (order id, StatusPill, payment and deposit badges), items with dates and cleaning window, pickup/return records with photos, BookingHistory, Actions card (disabled reasons as text), Payments panel, Notes; Pickup, Return, Extend, Cancel, Complete, Payment, Refund dialogs (lazy) | E: no notes / no payments · L: skeleton, "Checking availability…" in extend · X: not found, load error, each dialog's error · C: extension conflict with latest end, late-return collision banner, PICKUP_BALANCE_DUE, refund above held · O: every action disabled with the reason | 7 ✅ |
| AD-12 | Customers | `/admin/customers?q&filter` | Admin, Staff (D-140) | customers with stats | `GET /api/customers` | DataTable, search (name, phone, email), filter select, duplicate badge | E: no customers / no match · L · X · O | 4a, 7 ✅ |
| AD-12d | Customer profile (P-14) | `/admin/customers/[id]` | Admin, Staff | profile, duplicates | `GET/PATCH /api/customers/[id]`, `GET …/duplicates`, `POST/GET/DELETE …/id-proofs` | stats, DuplicatesCard + merge review (stub, D-156), Upcoming, booking history DataTable, ContactCard, MeasurementsCard (+ history, DayPicker), IdProofsCard (private note), Notes | E: no bookings / no measurements / no ID proofs · L · X: not found · C: duplicate phone on save · O: edits disabled with the reason | 7 ✅ |
| AD-13 | Email preview | `/admin/settings/emails/[template]` | Admin | template | — | placeholder until Phase 9 | X: unknown template → 404 | 4a placeholder, 9 (D-85) |

### POS
| ID | Screen | Route | Role | Data it needs | API endpoints | Key components | States to design | Phase |
|---|---|---|---|---|---|---|---|---|
| P-01 | Register (+ checkout and confirmation, D-136) | `/pos` | Staff, Admin | product lookup, cart (Zustand, persisted, D-128), POS settings, customers, availability | `GET /api/products/by-barcode/[code]`, `GET /api/products` (q, ids), `GET /api/products/[id]/availability`, `POST /api/availability/check`, `GET /api/settings/pos`, `GET/POST /api/customers`, `POST /api/orders`, `GET /api/orders/[id]`, `GET /api/bookings/[id]`, `POST /api/orders/[id]/email` | ScanField (scan + search in one, global capture, D-133), result cards, CartPanel (Sale/Rental toggle, qty, dates button, availability row), RentalDatesModal, CustomerPanel + quick-add Drawer, CheckoutPanel (totals, deposit apart, tenders, cash change, reserve without payment, terms, blockers), DiscountModal, WishlistModal, HeldCartsDrawer, Confirmation + receipt preview, ShortcutsModal; top strip PosStatusBar | E: "Scan or search to start" (held carts hinted) · L: skeleton on first load, "Checking availability…" per line, lookup spinner in the field · X: unknown barcode alert with the code (E10), lookup / search / settings errors, checkout errors in the panel · C: line unavailable with the conflicting windows and next free dates, last one, quantity over what's free, product no longer available, race lost at checkout (E1), wishlist claimed (E14) · O: banner, checkout and new customers disabled, cached lookups only (E11) | 5 ✅ (rentals and mixed carts included) |
| P-02 | Kiosk queue + load wishlist | queue drawer (status bar "Kiosk lists", F9, D-186); `/pos?wishlist=[code]` (D-182) or a scanned QR open the code loader | Staff, Admin | open lists, wishlist + availability, customers by phone | `GET /api/wishlists?status=open`, `GET /api/wishlists/[code]`, `POST …/claim`, `POST …/dismiss`, `GET /api/customers` | numbered rows in send order with Next and "asked first" warnings (D-188), Open and bill (hold, claim, modes, customer, D-190), Dismiss, code field; loader checklist with modes and notes | L · X: not found / expired · C: already claimed, some items unavailable · O: disabled | 8 ✅ (loader built on mocks in 5, D-134) |
| P-03 | Checkout (on the register, D-136) | `/pos` right column | Staff, Admin | cart, quote, customer, settings (methods, T&Cs) | `POST /api/orders/quote`, `POST /api/orders`, `GET /api/customers`, `POST /api/customers` | CustomerPicker, line summary, deposit summary, PaymentPanel, T&C checkbox, ConflictDialog. A mixed cart shows two sections, **Sale bill** (paid in full, own tenders) and **Rental booking** (Full rent / Advance / Nothing now, deposit now or at pickup, own tenders), one Complete (D-191, D-194) | L: quoting, submitting (button locked) · X: payment/validation · **C: BOOKING_CONFLICT / STOCK_INSUFFICIENT**, offering to edit dates or remove the line · O: submit disabled, cart kept | 5 (rental + mixed in 6) |
| P-04 | Order receipt | `/pos/orders/[id]` | Staff, Admin | order, payments, bookings | `GET /api/orders/[id]`, `GET /api/orders/[id]/invoice`, `POST /api/orders/[id]/email`, `POST /api/orders/[id]/payments`, `POST /api/orders/[id]/refunds`, `POST /api/orders/[id]/void` | Receipt view, Print/Email/PDF buttons, PaymentPanel (balance), Admin actions. On the register's confirmation: one card per bill, sale invoice (TBV-…) and booking (BK-…) with its receipt (RCP-…) or a booking slip when nothing was paid, each printed and emailed on its own (D-192) | L · X: email failed (retry) · O: print cached PDF, email disabled | 5 |
| P-05 | Orders list | `/pos/orders` | Staff, Admin | orders | `GET /api/orders` | DataTable, date filter, search by invoice no. | E: "No orders today" · L · X · O | 5 |
| P-06 | Bookings list (served by AD-11, D-140) | `/pos/bookings` | Staff, Admin | bookings by due bucket | `GET /api/bookings` | Tabs (Pickups today / Returns today / Overdue / All), DataTable, StatusChip | E per tab · L · X · O | 7 |
| P-07 | Booking detail (served by AD-11d, D-141) | `/pos/bookings/[id]` | Staff, Admin | booking, payments, returns, audit | `GET /api/bookings/[id]`, `PATCH /api/bookings/[id]`, `POST /api/bookings/[id]/complete` | timeline, line list, action bar (Pickup / Return / Extend / Cancel / Mark ready), DateRangePicker (edit dates) | L · X · C: date edit conflict, late-return collision banner · O: actions disabled | 7 |
| P-08 | Pickup (dialog on AD-11d, D-141) | `/pos/bookings/[id]/pickup` | Staff, Admin | booking, balance, deposit due | `GET /api/bookings/[id]`, `POST /api/bookings/[id]/pickup` | ScanInput (verify each item), checklist, PaymentPanel | L · X: wrong item scanned · C: balance due, too early · O: disabled | 7 |
| P-09 | Return (dialog on AD-11d) | `/pos/bookings/[id]/return` | Staff, Admin | booking, late-fee quote, deposit held | `GET /api/bookings/[id]`, `POST /api/bookings/[id]/return` | ScanInput, per-line condition picker, damage notes + photos, fee summary (dryRun), deposit refund, PaymentPanel | L: computing fees · X: refund > held · C: next booking collision warning · O: disabled | 7 |
| P-10 | Extend booking (dialog on AD-11d) | `/pos/bookings/[id]/extend` | Staff, Admin | booking, availability | `GET /api/products/[id]/availability`, `POST /api/bookings/[id]/extend` | DateRangePicker (end only), fee quote, PaymentPanel | L · C: collides with next booking (shows max possible end) · X · O | 7 |
| P-11 | Cancel booking (dialog on AD-11d) | `/pos/bookings/[id]/cancel` | Staff, Admin | booking, payments | `GET /api/bookings/[id]`, `POST /api/bookings/[id]/cancel` | reason select, refund lines, ConfirmDialog | L · X: refund > paid · C: status changed meanwhile · O | 7 |
| P-12 | Rental calendar | `/pos/calendar` | Staff, Admin | windows per product | `GET /api/calendar` | item × day grid (start/end/buffer shading), filters, keyboard nav | E: no bookings in range · L · X · O: last loaded data, read-only | 6 |
| P-13 | Customers (served by AD-12, D-140) | `/pos/customers` | Staff, Admin | customers | `GET /api/customers`, `POST /api/customers` | DataTable, search, create drawer | E · L · X · O | 5 |
| P-14 | Customer detail (served by AD-12d, D-140) | `/pos/customers/[id]` | Staff, Admin | customer, history, deposit held | `GET /api/customers/[id]`, `PATCH /api/customers/[id]`, `POST /api/customers/[id]/merge`, `DELETE /api/customers/[id]` | profile form, history tables, Admin merge/delete | L · X · E: no history · O | 5 |

### Kiosk
| ID | Screen | Route | Role | Data it needs | API endpoints | Key components | States to design | Phase |
|---|---|---|---|---|---|---|---|---|
| K-01 | Pair device | `/kiosk/pair` | Unpaired device | — | `POST /api/devices/pair` | large numeric keypad | L · X: invalid code, rate-limited | 8 |
| K-02 | Welcome / attract | `/kiosk` | Device | kiosk settings, featured products | `GET /api/kiosk/settings`, `GET /api/kiosk/featured` | black screen, arch slideshow (crossfade, D-171), touch anywhere, prefetches K-03 (D-174) | L · X: no featured → wordmark in the arch · O: "We’re offline for a moment" line | 8 ✅ |
| K-03 | Catalogue | `/kiosk/catalogue` | Device | products (public fields), facets | `GET /api/kiosk/catalogue`, `GET /api/kiosk/facets` | search, category + rent/buy chips, filter drawer (style, colour, size, price bands), sort, infinite grid (D-172), heart, wishlist counter | E: nothing matches / catalogue empty · L: skeleton grid, dimmed while refiltering · X · O: loaded pieces stay; unloaded filters say so | 8 ✅ |
| K-04 | Product detail | layer over K-03 (D-176) | Device | product | `GET /api/kiosk/products/[id]`, `GET /api/kiosk/products/[id]/availability` | swipe + pinch-zoom gallery, prices, "Check my wedding date" (D-166), Add to wishlist | L · X: removed product · O: opens from cache, date check disabled | 8 ✅ |
| K-05 | Wishlist | drawer on every browse screen (D-176) | Device | wishlist (session state, D-183) | `POST /api/kiosk/wishlists` | list, remove, note per item, event date, optional phone, "Send to staff" | E: "Your wishlist is empty" · L: sending · X: items gone (removed and said) · O: kept, send disabled | 8 ✅ |
| K-06 | Wishlist handoff | `/kiosk/wishlist/[code]` | Device | code, QR payload, expiry | `POST /api/kiosk/wishlists` (result) | drawn check, large code, QR (D-179), Done / Keep browsing; idle reset applies | X: expired, not a code · E: n/a | 8 ✅ |

## 3. Checks
- Screens: 8 auth/system + 15 admin + 14 POS + 6 kiosk = **43** (A-04 to A-06 added in Phase 2b; AD-11 to AD-13 in Phase 4a; AD-11d and AD-12d in Phase 7, which also serve P-06 to P-11, P-13 and P-14, D-140, D-141).
- Admin sidebar (D-73): Dashboard, Inventory (`/admin/inventory`, D-111), Bookings, Customers, Reports, Staff, Settings. AD-03/04/05 live under Inventory (the item stays active there); AD-07 and AD-10 join the sidebar when built.
- Every screen has a route, a role, ≥ 1 endpoint and a phase (2–9). Phase 10 adds no screens.
