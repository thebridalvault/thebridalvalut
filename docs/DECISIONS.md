# Decisions (index)

One line per decision. **Full text, reasons and refs: `docs/archive/decisions-full.md`** (grep the ID; don’t read the whole file).
Status is *Proposed* (owner to confirm) unless marked. New decisions: add the full row to the archive and one line here.

## Phase 0: analysis (D-01–D-32)
- **D-01** Phase 0 audit ran against the spec (Phase 1 code absent) *[Accepted]*
- **D-02** No public signup: `/setup` only with 0 admins + `SETUP_TOKEN`; staff join by invite
- **D-03** Invite and reset tokens stored hashed on the User doc (one active token per user)
- **D-04** Kiosk is a paired device with a revocable cookie, not a user
- **D-05** Customers have no accounts
- **D-06** Order is the parent of a checkout (sale lines + bookings), with one invoice
- **D-07** Blocking windows stored per booking line
- **D-08** Rental days inclusive (`end − start + 1`)
- **D-09** Early return shrinks the window to return + buffer
- **D-10** Late return is never rejected
- **D-11** "Mark ready" may end the buffer early (Staff, audited)
- **D-12** Lost and damaged handled through ReturnRecord + product status, not booking statuses
- **D-13** Checkout re-checks availability in a Mongo transaction with a product version bump
- **D-14** Idempotency-Key on all money-moving POSTs
- **D-15** POS checkout and status actions disabled while offline
- **D-16** Backdating is Admin-only, with a reason
- **D-17** Wishlist built on the device, submitted once, 6-char code + QR, 24 h TTL
- **D-18** Invoice format `{prefix}-{YYYY}-{000001}`, yearly counter
- **D-19** Payments are append-only
- **D-20** No cart holds
- **D-21** Price, deposit and buffer snapshotted on booking lines
- **D-22** ~~Admin-only password reset~~ → superseded by D-56 *[Superseded]*
- **D-23** Product `tracking: unique \| quantity`
- **D-24** ~~jsPDF for v1 PDFs~~ → superseded by D-199 (print) and D-239 (server PDFs) *[Superseded]*
- **D-25** ~~Kiosk shows no date availability~~ superseded by D-166
- **D-26** Admin can use every POS screen
- **D-27** Store timezone setting defines "today"
- **D-28** Pickup requires full balance + deposit (configurable, Admin override; balance part off by default since D-195)
- **D-29** Typed API client with `NEXT_PUBLIC_API_MODE=mock\|live`
- **D-30** Design brief references tokens and presets by role *[Accepted]*
- **D-31** Sales must be paid in full at checkout
- **D-32** Single store, single language

## Phase 2a: foundation and shells (D-33–D-55)
- **D-33** Modal, Drawer and ConfirmDialog use `@radix-ui/react-dialog` (headless)
- **D-34** Keep react-hook-form + @hookform/resolvers/zod and lucide-react as briefed
- **D-35** `Stepper` is a numeric quantity stepper (label copies, cart quantity), not a progress stepper
- **D-36** `StatusPill` covers `draft` plus the five state-machine statuses, with the icons and extra cues from colour-system.md…
- **D-37** Added `drawerLeft` to `src/lib/motion.ts`: an exact mirror of `drawerRight` (same spring and exit)
- **D-38** Targets: `--target-min` is 44 px (admin), 48 px (POS), 56 px (kiosk)
- **D-39** `Button` gained one additive prop, `forceState?: 'hover' \| 'tap'`, for design-system previews only
- **D-40** Non-colour tokens (type scale, density, layout, z-index) live in `src/styles/foundation.css`
- **D-41** Fonts: Cormorant Garamond (display) and Inter (UI) via next/font
- **D-42** `/dev/design-system` returns 404 in production unless `NEXT_PUBLIC_ENABLE_DESIGN_SYSTEM=true` at build time
- **D-43** Note only, no value change: CLAUDE.md's "cherry on black is 3.5:1" is measured against `#000` *[Accepted]*
- **D-44** Stack versions: Next 16 (App Router, Turbopack), React 19, Tailwind 3.4 (matches the supplied config), framer-motion…
- **D-45** Toasts: error toasts stay until dismissed; others auto-dismiss after 5 s and pause on hover or focus
- **D-46** DateRangePicker: `today` is a required prop (from `toStoreDay()`)
- **D-47** POS shortcuts live in `PosShell`: F2 focuses `[data-pos-search]`, Esc (with no dialog open) focuses…
- **D-48** Placeholder marketing lines in the shells ("Every gown, accounted for.", "Find the gown, then the moment.") are…
- **D-49** `scripts/check-contrast.ts` understands colour-system.md's four shapes: the core palette's prose Contrast column…
- **D-50** Calendar booked days are solid (doc), with the day number struck through as the non-colour cue
- **D-51** Cherry restraint: Tabs underline and the picker's "today" dot are ink; the POS nav indicator is white
- **D-52** Toasts sit on `ink-raised` (doc)
- **D-53** Kiosk: `(kiosk)` layout is a bare full-screen frame
- **D-54** Admin and POS content sit on a white page; admin sidebar is `ink-raised` (active item `ink-hover` + cherry-on-dark bar)
- **D-55** Note only: colour-system.md lists error text on tint (`#7F1D1D` on `#FBE9E7`) as 8.6:1; computed 8.55:1, which rounds…

## Phase 2b: auth screens (D-56–D-69)
- **D-56** Self-service password reset (`/forgot-password`), admins can still send links
- **D-57** Routes renamed to the brief's: `/accept-invite/[token]` (was `/invite/[token]`), `/reset-password/[token]` for reset…
- **D-58** `/signup` is an informational page ("accounts are by invitation", 3 steps, link to setup for new stores) *[Accepted]*
- **D-59** New error code `INVITE_USED` (410), split out of `INVITE_INVALID`, so the invite and reset screens can say "already…
- **D-60** Password policy (`src/validators/password.ts`, one list for UI and API): 12–128 characters, upper and lower case, a…
- **D-61** Login lockout: 5 failures for one email within 15 min → 5-minute lock (`RATE_LIMITED` + `retryAfterSec`)
- **D-62** Route guard is `src/proxy.ts`: Next 16 deprecated `middleware.ts` and renamed it to `proxy.ts` (same matcher API, Node…
- **D-63** `SetupInput` = setup code (kept, D-02) + store name + admin name + email + password + confirm
- **D-64** `AcceptInviteInput` gains `name` (prefilled from the invite, editable)
- **D-65** After sign-in: honour `?next=` only if it is a same-site path, not an auth page, and allowed for the role; otherwise…
- **D-66** Session: 8 h (mock)
- **D-67** Sign out always asks first
- **D-68** Every auth state is reachable from the dev-only Dev states drawer, `?state=` (screen states) and…
- **D-69** `/kiosk/pair` placeholder page added so the proxy's unpaired-device redirect lands somewhere until Phase 8

## Phase 4a: admin on mock services (D-70–D-90)
- **D-70** The typed API client lives in `src/services/` (Phase 4a brief), not `src/lib/api/`
- **D-71** Services throw `ApiError {code,message,status,details}`; `NETWORK` = no response
- **D-72** Mock switches are `?scenario=slow,error,offline,empty,conflict` (api-contract §6)
- **D-73** Admin nav = the brief's seven items in two groups: Operations (Dashboard, Inventory, Bookings, Customers, Reports) and…
- **D-74** New admin screens AD-11 Bookings (`/admin/bookings`) and AD-12 Customers (`/admin/customers`): read-only admin views…
- **D-75** Collapsible sidebar: an icon rail (`--sidebar-w-collapsed` 4.5rem) persisted per browser in localStorage
- **D-76** Global search makes three parallel list calls (`products`, `customers`, `orders`, 5 each), with no new search endpoint
- **D-77** `GET /api/dashboard` returns `{ asOf, today, tomorrow, kpis, schedule: { today, tomorrow }, alerts }`
- **D-78** Revenue = money taken for sales, rentals, late, damage and extension fees, minus refunds, grouped by store-local day
- **D-79** `POST /api/users` returns `{ user, invite: { url, expiresAt } }` and `POST /api/users/[id]/invite` returns `{ url,…
- **D-80** Categories are their own resource: `GET/POST /api/categories`, `PATCH/DELETE /api/categories/[id]`, `CategoryDTO { id,…
- **D-81** An admin can't change their own role or status: `409 SELF_CHANGE_NOT_ALLOWED`
- **D-82** Cancelling an invite (`DELETE /api/users/[id]/invite`) kills the link but keeps the person as `invited` with no live…
- **D-83** StoreSettings shape (`src/validators/settings.ts`): profile (`storeName, address, phone, email, taxId?, timezone,…
- **D-84** Dashboard quick actions: Call (`tel:`) and Details (a read-only booking drawer)
- **D-85** Email templates tab lists the five emails (invoice/receipt, booking confirmation, cancellation, staff invite, password…
- **D-86** Charts use recharts 3.10 with its animation turned off (Framer Motion only)
- **D-87** Mock auth seed users now use the staff fixtures' ObjectIds and Indian names (Meera Krishnan = owner, Priya Sharma =…
- **D-88** Additive DTO fields: `BookingSummary` gains `orderId, customerId, customerPhone?, firstItemName, balanceDue,…
- **D-89** Needs-attention rules: return collision, overdue, unpaid balance, booked out
- **D-90** Admin-only access is enforced twice in the UI: by the proxy (route) and by `RequireRole roles={['admin']}` in the admin…

## Phase 4b: performance (D-91–D-98)
- **D-91** Data cache = SWR behind `useQuery`/`usePagedList`; stale-while-revalidate, 5 s dedupe
- **D-92** Mock services and mock auth load lazily (`lazyService`); no zod/fixtures in page bundles
- **D-93** `GET /api/reports/revenue` also accepts `?days=N` (the N store-local days ending today)
- **D-94** Heavy or rarely used client UI is code-split with `lazyComponent` (`src/components/lazy.tsx`), not `next/dynamic`: the…
- **D-95** Hovering, focusing or touching a sidebar link prefetches that page's first data (same cache keys the page uses,…
- **D-96** Every route has a `loading.tsx` that mirrors its page layout with the real title (admin pages, email preview, POS,…
- **D-97** Mock latency lowered from 300–550 ms to 80–180 ms, about what a fast API answers in
- **D-98** React Compiler on (automatic memoization)

## Phase 3: inventory (D-99–D-118)
- **D-99** `src/validators/product.ts` written from the contract (Phase 1 file absent); SKU unique, upper-case
- **D-100** `POST /api/products/bulk` (activate/deactivate/set_category); deactivating with bookings needs `confirmFutureBookings`
- **D-101** List filters: `size`, `colour` (exact, case-insensitive), and `availableFrom` + `availableTo`: only active rentable…
- **D-102** Primary image = first image; photos via `next/image` in a fixed 3:4 box
- **D-103** Uploads go to `POST /api/uploads/product-images` (jpg/png/webp ≤ 5 MB), not `/products/[id]/images`
- **D-104** `GET /api/products?ids=a,b,c` returns those products (the labels page; ≤100 per page, the page fetches in chunks)
- **D-105** `GET /api/bookings?period=current\|past`: `current` = reserved, picked up or in cleaning, soonest start first
- **D-106** `?scenario=bulk` seeds 1,200 extra products (read when the tab's mock DB is first built), to check the inventory list…
- **D-107** Stock can’t drop below units booked from today: `409 STOCK_BELOW_BOOKED`
- **D-108** Product status in the UI: `archived` reads "Inactive"; the actions are Deactivate (active → inactive) and Activate (any…
- **D-109** `UnsavedChangesGuard`: reload/close prompt + confirm on in-app links (can’t catch Back)
- **D-110** `Button.tsx` gains `ButtonLink`: the same variants, sizes and motion, rendered as a Next.js `<Link>`
- **D-111** Inventory routes `/admin/inventory`, `/new`, `/[id]?tab=`, `/[id]/edit`, `/labels`; `/admin/products` redirects
- **D-112** Labels print from the browser (mm CSS, `@page`): A4 24-up and 50×25 mm roll; no PDF endpoint
- **D-113** Product availability timeline: 7 months, free/partial/booked/cleaning days, bars split rental vs cleaning
- **D-114** Prices are typed in major units and stored as integer minor units as the person types (`MoneyInput`); each price…
- **D-115** Edit form pinned to its opening version; `STALE_VERSION` banner keeps edits
- **D-116** Barcode = “Same as the SKU” (default) or an existing tag; scanner Enter checks duplicates
- **D-117** `Checkbox` gains `compact` for table rows and cards: no row padding, a visually hidden label (still the accessible…
- **D-118** Mock product photos are generated SVG illustrations (`public/mock/products`, `scripts/generate-mock-images.ts`): a…

## Phase 5: POS register and checkout (D-119–D-139)
- **D-119** One checkout = one Order with its sale lines and at most one Booking
- **D-120** `src/validators/booking.ts` written from the contract (Phase 1 file absent)
- **D-121** `POST /api/availability/check` takes sale + rental lines, in cart order; per-line status, conflicts, next free start
- **D-122** Cart pricing is one pure module (`src/lib/pricing.ts`) for register and handler
- **D-123** `StoreSettings.rental.minAdvanceBp` (OQ-14, basis points of the rental total, default 0; "Reserve without payment" → "Nothing now", D-194)
- **D-124** One cart discount split over lines; Staff limited to `staffMaxDiscountPercent` (default 0)
- **D-125** Customer quick add: name + phone required; `409 DUPLICATE_PHONE` on same last 10 digits
- **D-126** Payment methods stay plain labels (OQ-05)
- **D-127** `GET /api/settings/pos`: register settings subset, readable by Staff
- **D-128** POS cart store: Zustand 5.1 `usePosCart` (`src/stores/usePosCart.ts`) persisted to `localStorage` (`tbv-pos-cart`):…
- **D-129** A product that can be rented and sold is added in the mode last chosen on this terminal (default Rental)
- **D-130** Scan sounds (Web Audio: one high beep for added, two low buzzes for a problem) are on by default, with a per-terminal…
- **D-131** `Button` gains `lift={false}` (press feedback only, no hover lift or shadow) for dense POS lists
- **D-132** POS shortcuts are F-keys only: F1 help, F2 search, F3 customer, F4 checkout, F6 discount, F7 hold, F8 remove, F9 wishlist, Esc
- **D-133** One field for scan and search: ≥4 keys < 40 ms apart + Enter = scan; global capture when nothing is focused
- **D-134** Wishlist loader mocked (codes K7M2QX, R4TD9P, EXP4RD, TKN8WS); QR payload `TBV-WL:<code>`
- **D-135** Rental dates are picked in a modal (two months, legend), not inline on the line
- **D-136** Checkout lives on the register (right column); confirmation replaces it in place
- **D-137** A scan on the confirmation screen starts the next sale
- **D-138** Held carts live on the terminal (persisted with the cart), reserve nothing (E1), and resuming swaps with the current…
- **D-139** Cache guard only clears when someone signs out or is replaced

## Phase 7: bookings and customers after the sale (D-140–D-163)
- **D-140** Staff may open `/admin/bookings` and `/admin/customers`; POS nav links there
- **D-141** Booking actions are dialogs on `/admin/bookings/[id]`, driven by `bookingActionState`; disabled ones show why
- **D-142** Bookings views: list, calendar (pickups/returns per day), timeline (effective windows, clash = Σqty > usable)
- **D-143** Pickup needs the balance (if configured) and the deposit paid; Admin-only override with reason; `earlyPickupDays`
- **D-144** Staff cancel up to and including the start day; after that Admin only; picked-up can’t be cancelled
- **D-145** Photo ID check at pickup is required (changes OQ-43)
- **D-146** Return conditions: good / needs repair / damaged / lost; non-good units go out of service or out of stock
- **D-147** Late fee charged per returned line; Admin may change or waive it with a reason
- **D-148** `PATCH /api/bookings/[id]` takes `{ notes }` (staff notes, ≤ 1,000 characters, audited as `booking.notes`)
- **D-149** Mark cleaned early needs a reason; T7a auto-completes lazily on read
- **D-150** `POST /api/orders/[id]/refunds` (Admin) gains `kind: refund | deposit_refund` (default refund) and `bookingId`
- **D-151** Fees taken from the deposit = paired `deposit_refund` out + fee in, method “Deposit offset”
- **D-152** Measurements are entries with a “measured on” day; newest is current, rest is history
- **D-153** ID proofs are private files: metadata in DTOs, 5-min signed view links (audited), Admin-only delete
- **D-154** Booking lines snapshot `priceUnit` and `rentalDays`
- **D-155** Customer list rows carry stats + `filter`; “upcoming events” = the customer’s upcoming bookings
- **D-156** Duplicate suggestion (same phone or email) is a UI stub; merge disabled until the endpoint exists
- **D-157** `GET /api/bookings/counts` for the status tabs
- **D-158** `GET /api/calendar` also takes `q` (name, SKU, barcode) and returns each window's invoice number, buffer and `overdue`,…
- **D-159** Condition photos via `POST /api/uploads/booking-photos` (private), optional
- **D-160** Extend checks open lines with own buffers; conflict returns `latestEnd`; nobody overrides
- **D-161** Return day = today; Admin may backdate with a reason; partial returns refund only their deposits; E3 collisions listed
- **D-162** One Idempotency-Key per attempt for every booking money/status action
- **D-163** Store date format = store locale via `Intl`; `DayPicker` replaces native date inputs

## Phase 8: kiosk (D-164–D-183)
- **D-164** Product `tags` (silhouette/style), typed on the product form, filtered on the kiosk
- **D-165** Kiosk catalogue query (q, category, mode, colour/size/tag lists, price bands, sort) + `/api/kiosk/facets`, `/settings`
- **D-166** "Check my wedding date": yes/no only, checkout window rule, nothing held (supersedes D-25)
- **D-167** Wishlist input = items with optional notes, event date; code stays 6 chars (phone opt-in superseded by D-184)
- **D-168** Kiosk images carry a tiny blurred `placeholder` data URI; `ProductImage` gains `blurDataURL`
- **D-169** `StoreSettings.kiosk`: `showPrices` (store-wide) and `idleSeconds` (default 60); Settings › Kiosk tab
- **D-170** Staff exit: 2 s hold top-left → PIN (server-checked, 5 tries) → POS / Admin / Restart; mock PIN 2468
- **D-171** Product `featured` flag feeds the attract slideshow (≤ 6); newest with a photo when none
- **D-172** `useInfiniteList` (swr/infinite) for the kiosk grid, 24 per page, `content-visibility` cards
- **D-173** Button/IconButton ≥ 56 px under comfortable density; kiosk sets it on `<html>` for portals
- **D-174** Attract screen prefetches settings, facets, catalogue page 1, route and code
- **D-175** Idle: 60 s → "Still browsing?" 10 s ring → clear session → attract (client navigation)
- **D-176** K-04 is a layer over the catalogue, K-05 a drawer; only K-06 has its own route
- **D-177** Price filter = 4 geometric bands from the catalogue's price range
- **D-178** Kiosk money drops a zero minor part (`wholeWithoutMinor`)
- **D-179** QR via `uqr` 0.1.3, payload `TBV-WL:<code>`, SVG
- **D-180** Kiosk lockdown: no page zoom, pull-to-refresh, selection or callouts (axe meta-viewport accepted)
- **D-181** Mock-only "Use as a demo kiosk" on `/kiosk/pair`
- **D-182** `/pos?wishlist=<code>` opens the loader
- **D-183** `useKioskWishlist` in sessionStorage; sending empties it (mock tab sharing superseded by D-187)

## Phase 8b: kiosk → POS queue (D-184–D-190)
- **D-184** Kiosk requires name and mobile before sending (supersedes D-167's opt-in phone)
- **D-185** Customer picks Rent or Buy per item on the kiosk; `items[].mode`
- **D-186** POS kiosk queue (status bar, F9) + one-click "Open and bill"; `GET /api/wishlists?status=open`, `…/dismiss`
- **D-187** Dev-only shared wishlist store (`/api/dev/wishlists*`) so tablet and computer share lists in mock mode
- **D-188** First come, first served: server-time order, "asked first" warning + confirm on shared pieces (not a block)
- **D-189** `allowedDevOrigins` from `DEV_ORIGINS` for a tablet on the LAN
- **D-190** Kiosk list customer: phone match attaches, new number = one-tap "Add as new customer"

## Phase 8c: separate bills for sale and rental (D-191–D-197)
- **D-191** A mixed cart makes two orders in one transaction (one Idempotency-Key): a sale order, paid in full, and a rental order with its booking; `Order.kind`, `Order.number`
- **D-192** Rental bills are receipts, one per payment event (money in on a booking); none for refunds or deposit offsets; nothing paid → a booking slip, not a bill
- **D-193** Three number series with their own counters: sale invoices TBV-…, bookings BK-…, receipts RCP-…; prefixes in Settings › Invoice; `bookingNumber` replaces `invoiceNumber` on bookings
- **D-194** Checkout rent now: Full rent (default) / Advance (≥ minimum) / Nothing now (only at 0% minimum), on any cart; replaces the "Reserve without payment" checkbox
- **D-195** The rental balance can be paid at pickup or return: `requireFullPaymentAtPickup` default off; wording via `balanceDueWhen()`
- **D-196** At return, unpaid rent is a charge: the deposit offset and money collected pay rent, then late fees, then damage (extends OQ-21, D-151)
- **D-197** Minimum advance editable in Settings › Rental rules; printing via `printDocument()` (its own root, so a toast can print after its dialog closed)

## Phase 9: documents, emails and reports (D-198–D-206)
- **D-198** One invoice function `invoiceTotals()` in `src/lib/money.ts`, used by the POS, every balance, the invoice and the reports; `npm test`
- **D-199** Invoices are print-ready HTML/CSS, A4 and 80 mm; preview `/admin/bookings/[id]/invoice`; PDF later from the same page by headless Chrome (supersedes D-24 for invoices)
- **D-200** Emails: plain responsive HTML from pure TS (no React Email), 9 templates incl. reminders (supersedes OQ-35), daily 09:00 schedule, test send stub
- **D-201** `terms.refundPolicy` printed on every invoice, receipt and slip
- **D-202** `emailSender.reviewUrl` for the thank-you email; empty asks for a reply (superseded by D-383: removed)
- **D-203** Reports revenue / items / balances / overdue / staff with preset or dates, comparison, revenue grouping; definitions in the archive
- **D-204** CSV export via `?format=csv`, columns in `src/lib/report-csv.ts`, BOM + CRLF + formula guard
- **D-205** Report charts are text first: summary sentence, values beside bars, Up/Down words
- **D-206** Reports Admin only; the invoice page admits Staff like the booking pages

## Phase 9b: staff sales attribution (D-207–D-208)
- **D-207** Optional "Closed by" at POS checkout (`salesStaffId`): never a blocker, cleared after each sale, kept on held carts; unpicked orders are "Not assigned", never credited to the cashier; Staff tab ranks by value closed (checkout total)
- **D-208** `GET /api/users/directory` (Staff and Admin): active users, id + name + role only
- **D-209** Mixed checkout as bill tabs (one bill on screen, status per bill, fixes switch tab), no combined total, footer shows Taking now + one Next step; POS customer card shows name, mobile, email only
- **D-210** No "customer accepts the terms" checkbox on the POS: staff ticked it, so it meant nothing; the customer signs the terms printed on the booking documents; checkout sends `termsAccepted: true` + the terms version for rentals
- **D-211** Rental dates for all rentals at once: a cart bar with 2+ rentals and a This item / All rentals switch in the picker (booked days of every item, longest buffer); per-line dates unchanged. Scanner bursts timed by `event.timeStamp`, so a render mid-scan can't split a code
- **D-212** POS top-bar screens open under the POS bar at `/pos/{orders,bookings,calendar,customers}` (admin booking/customer screens reused, links via `usePaths()`); new POS Orders list; scanner status and Kiosk lists left the top bar (queue count on the register's Kiosk lists button)
- **D-213** Bookings timeline view removed (List and Calendar remain; POS Calendar opens the month calendar); `GET /api/calendar` and its types dropped; the product availability timeline (AD-04) stays

## Phase 10: release hardening (D-214–D-227)
- **D-214** System pages: shared `SystemPage` for 404, 500 (`error.tsx`, offline-aware, + `global-error.tsx`), `/offline`, `/maintenance`; `MAINTENANCE_MODE=1` → every page 503 + Retry-After
- **D-215** Zod out of first loads: kiosk constants in zod-free `src/lib/kiosk-constants.ts`; POS checkout schema loads in the background
- **D-216** `NEXT_PUBLIC_API_LIVE=svc,svc` switches single services (and `auth`) to the real API; `isLive()` in `services/config.ts`
- **D-217** Stagger cascades capped at 8 items (DataTable rows, kiosk cards): entrances end within 0.6 s
- **D-218** No entrance animation on a full page load (`useEntrance`): server HTML paints before JS; client navigations still animate
- **D-219** DataTable cells stay on one line (`wrap: true` for free-text columns); narrow screens scroll the table sideways. POS bar fits at 1024 (wordmark and Held carts label from 1280)
- **D-220** A dialog fading out doesn't block keys or scans (`isDialogOpen()` ignores `data-state=closed`); scan refocus never steals from a text field
- **D-221** Motion audit limits from `motion.ts` (motion-system.md missing): tweens ≤ 600 ms, springs settle ≤ 750 ms; attract crossfade and countdown ring exempt
- **D-222** Kiosk zoom lock (D-180) kept as a documented accessibility exception
- **D-223** Mock auth fails with NETWORK when the browser is offline (like the service mocks)
- **D-224** `RoleGate optimistic` on proxy-guarded screens: no layout shift when the session loads (dashboard CLS)
- **D-225** API `401 UNAUTHENTICATED` → immediate session re-check → session-expired modal
- **D-226** Tests: `node:test` + happy-dom + Testing Library; Playwright flows/audits on a production build; scans via CDP with fixed timestamps
- **D-227** Lighthouse: admin desktop preset; kiosk 90+ on a store-Wi-Fi tablet profile, slow-4G result documented until page 1 is server-rendered

## Phase B-pre: backend contract (D-228–D-243)
- **D-228** ~~Backend phases B0–B8~~ → superseded by D-250 (the owner's phase list) *[Superseded]*: was B0–B8 (foundation, auth, users/sessions, catalogue/settings, customers, availability/checkout, booking lifecycle, kiosk/wishlists, reports/documents/ops), aligned with handoff §7; endpoints per phase in `docs/backend/api-contract.md` §3
- **D-229** `docs/backend/` is canonical for server work; `docs/01-analysis/*` and `docs/handoff/backend-integration.md` stay as history with a banner
- **D-230** Auth.js v5 (pinned beta), credentials + argon2id (`@node-rs/argon2`), JWT 8 h; sign-in via `POST /api/auth/login` wrapping `signIn()` so errors use the standard envelope
- **D-231** *(superseded by D-343)* TOTP MFA required for Admin (`MFA_ENROLLMENT_REQUIRED` until enrolled), optional for Staff (`security.requireStaffMfa`), 10 recovery codes *[owner's choice]*
- **D-232** Step-up re-auth (password + TOTP, 10 min) for refunds, void, user role/status/MFA reset, sensitive settings, customer delete/merge, ID-proof delete, devices; not for ID-proof views or POS transitions
- **D-233** `AuthSession` per sign-in + `User.sessionVersion`; the `jwt` callback re-validates every ≤ 60 s (deactivate, role change, reset, revoke end sessions within a minute); session list on `/account/security`
- **D-234** Permission strings (`resource:action`) in `src/server/permissions.ts`; every handler uses `apiRoute({ permission, auth, … })`, every protected page `requirePageAuth()`
- **D-235** Validation stays `400 VALIDATION_FAILED` (no 422); Auth.js codes (`too_many_attempts`, `mfa_required`) map to `RATE_LIMITED` / `MFA_REQUIRED`
- **D-236** Hosting: Vercel (Node runtime) + Atlas replica set; daily job = Vercel Cron hourly with a store-local 09:00 guard *[owner's choice]*
- **D-237** Files on AWS S3: public bucket/CloudFront for product images; private bucket with SSE-KMS for ID proofs and booking photos, presigned GET only *[owner's choice]*
- **D-238** Uploads go browser → S3 by presigned POST, then a server `complete` step (magic bytes, `sharp` re-encode strips EXIF, placeholder); booking photos stored as keys. Reason: Vercel's 4.5 MB body cap
- **D-239** Server PDFs with `@react-pdf/renderer` (A4 + 80 mm) from `src/lib/invoice.ts` models; replaces Puppeteer (brief) and D-24; amends D-199 (print stays HTML) *[owner's choice]*
- **D-240** Email via Resend from a verified store subdomain (SPF/DKIM/DMARC); sender from `StoreSettings.emailSender`
- **D-241** Encryption scope (customer-data part superseded by D-250: B4 encrypts it): TOTP secret AES-256-GCM (app key); ID proofs and photos SSE-KMS; customer name/phone/email plaintext (search) with redaction in logs and audit
- **D-242** Held carts stay client-side in v1 (no server `HeldCart`)
- **D-243** Rate limits, idempotency records and lockouts in Mongo with TTL indexes (no in-memory state on serverless)

## Phase B0: backend foundation (D-244–D-249)
- **D-244** `Customer.phoneKey` indexed but **not unique**: duplicates already exist (seed, imports, races) and the profile merges them; create/update refuse a new duplicate with `DUPLICATE_PHONE`
- **D-245** Server tests are `*.server-test.ts`, run by `npm run test:server` with `--conditions=react-server` (so `import 'server-only'` resolves) on an in-memory Mongo replica set; also in CI
- **D-246** `requirePageAuth()` is a no-op until `auth` is live (mock mode keeps the proxy + mock session); wired into the route-group layouts in B1
- **D-247** Production fails closed: missing required env (`DATA_ENCRYPTION_KEY`, `HASH_PEPPER`, `CRON_SECRET`, grows per phase) or no database → `503 SERVICE_UNAVAILABLE`; logs name the variable, never the value
- **D-248** Idempotency: an `in_progress` record older than 60 s is taken over (crash after commit); money handlers also store the key on what they create (`Order.idempotencyKey`, unique) so a re-run finds the first result
- **D-249** The offline banner polls `GET /api/health` only when some service is live (`anyLive`); mock mode never asks a server it doesn't have

## Phase B0 (owner's prompt): core models (D-250–D-254)
- **D-250** Phases follow the owner's list: B0 core models · B1 security core (login, sessions, roles, audit, headers, setup) · B2 invites, reset, admin 2FA, devices, settings · B3 inventory, uploads, barcode · B4 customers with **encrypted** personal data · B5 booking engine + payments · B6 kiosk · B7 invoices, PDFs, email, reminders, reports, audit API · B8 security tests, monitoring, hardening, backups · Go-live *[owner's list]*
- **D-251** Where the B0 prompt and the frontend contract differ, the contract wins (field names, Category collection, measurements, separate bills, BK-/TBV- numbers, per-line deposit, non-unique phone/email): table in data-model.md §5
- **D-252** `getAvailability()` lives in `src/server/availability.ts`; `src/lib/availability.ts` stays pure and client-safe. Summing overlaps is exact for qty 1, conservative above; checkout re-checks per day
- **D-253** Booking windows are derived by the model hook (start; end/return day + buffer; lost no buffer; capped at the cleaning-done day); `rentalDays`/`lineTotal` snapshot on create; `rentalTotal`/`depositTotal` always recomputed
- **D-254** Strict cart lines (prices or sale dates rejected), `DateOnly` rejects impossible days, phone normalised to single spaces, optional customer `address`; product prices must be above zero for each mode offered

## Phase B1: security core (D-255–D-268)
- **D-255** Sessions: 8 h absolute (contract, not the prompt's 12 h) + idle timeout Admin 30 min / Staff 60 min; the 30 s session poll isn't activity; `lastSeenAt` ≤ once a minute
- **D-256** (superseded by D-346) Password policy per NIST SP 800-63B: 12–128 chars, blocklist, no email name part, **no forced character classes** (drops the case and digit/symbol rules); argon2id input NFKC-normalised; setup code 32+ chars
- **D-257** *(superseded by D-343)* Admin MFA: API gate on from B1; page redirect to enrolment off until B2 ships `/account/security` (`ADMIN_MFA_PAGE_GATE`)
- **D-258** Auth.js HTTP endpoints not exposed (no `[...nextauth]` route); `/api/auth/login` and `/signout` drive `@auth/core` `Auth()` directly; `next-auth@5.0.0-beta.32` + `@auth/core@0.41.3` pinned exactly
- **D-259** `POST /api/auth/signout` is public (clears stale cookies), origin-checked; revokes + audits only a live session
- **D-260** Nonce CSP set by the proxy; root layout `force-dynamic` so every page gets a fresh nonce; `upgrade-insecure-requests` production only
- **D-261** Setup stores only `StoreSettings.storeName` (upsert); B2's settings handler fills the rest
- **D-262** B1 prompt vs contract: keep `src/server/*` paths, the contract's permission vocabulary, 400 not 422, 100 KB bodies, `deactivated`, `AuthSession`, `entity/entityId`; hashed IPs only (table: security.md §15)
- **D-263** CSRF: `Origin` required and equal to `APP_URL` (prod); `Sec-Fetch-Site` must be same-origin when sent; Referer fallback dropped; JSON bodies only (415)
- **D-264** Sign-in throttle counts every attempt: 5 per hashed email + 30 per IP per 15 min (success clears the email window); 10 consecutive wrong passwords lock 30 min. Supersedes D-61's 5 failures → 5 min
- **D-265** Session id: JWT carries a random 32-byte `sid`, the DB stores only `sha256(sid)`; `AuthSession._id` is the public handle; the guard re-validates on **every** request (stronger than D-233's ≤ 60 s)
- **D-266** `TRUST_PROXY`: `X-Forwarded-For` read only when true (Vercel); else client IP is `unknown` (one shared per-IP bucket)
- **D-267** Audit rows gain `outcome`, `actorRole`, `ipHash`, `userAgent`, `meta`; best effort unless critical or in a transaction; 403s audited as `access.denied`; secret-looking keys scrubbed at any depth
- **D-268** Crypto: AES-256-GCM `v1.iv.tag.ct` with AAD context; HKDF subkeys of `DATA_ENCRYPTION_KEY` for encryption and blind indexes; `safeEqual` constant time for any length

## Phase B2: invites, reset, admin 2FA, devices, settings (D-269–D-280)
- **D-269** B2 prompt vs contract: the contract's paths (`/api/users*`, `/api/invites/[token]*`, `/api/password-reset`, `/api/auth/mfa*`, `/api/auth/step-up`, `/api/me/sessions*`); prompt-only endpoints added in contract style (`POST /api/auth/password/change`, `POST /api/users/[id]/{unlock,sign-out}`, `GET /api/auth/mfa`); one link per User (D-03) instead of Invite/PasswordReset collections; Staff read settings via `/api/settings/pos` (table: security.md §23)
- **D-270** Settings setup leaves only `storeName`: reads fill the rest from `SETTINGS_DEFAULTS` (Asia/Kolkata, en-IN, INR, no tax, Cash/UPI/Card, buffer 2), the first save writes the whole document; `getStoreSettings()` caches 30 s per instance, a save clears it
- **D-271** `GET /api/invites/[token]` masks the email (`ka•••@…`, the prompt); accept answers the full email. A used link keeps its hash with `usedAt`, so a reuse answers `INVITE_USED`
- **D-272** Reset links last 30 minutes (prompt; contract said 1 h), admin-sent ones too
- **D-273** Step-up lasts **5 minutes** (prompt; contract D-232 said 10) and is stored as `AuthSession.stepUpAt` (per device, not in the JWT); **every** `PATCH /api/settings` needs it (prompt; contract only for some sections)
- **D-274** Email: Resend REST API, `"<sender name>" <no-reply@EMAIL_FROM_DOMAIN>` with reply-to the store address; `RESEND_API_KEY` + `EMAIL_FROM_DOMAIN` required in production; failures logged in `EmailLog`, never thrown; forgot-password work runs after the response (`after()`); new `password-changed` template (10th)
- **D-275** *(superseded by D-343)* TOTP RFC 6238 (SHA-1, 6 digits, 30 s, ±1 step), `mfa.lastUsedStep` advanced atomically (replay and parallel reuse refused); wrong codes count toward the lockout; 10 recovery codes `xxxxx-xxxxx` (~50 bits, contract said `xxxx-xxxx`), stored as `HMAC(HASH_PEPPER)`, pulled atomically on use
- **D-276** Breached passwords: HIBP range API (5-char SHA-1 prefix, `Add-Padding`), 3 s timeout, fails open with a log; checked on invite accept, reset, change and setup
- **D-277** `StoreSettings.security.requireStaffMfa` gates Staff like Admins (API 403 + page redirect); `Session.user.mfaRequired` added; Settings › Security tab (part of G-08)
- **D-278** Devices list shows a coarse "Chrome on macOS", sign-in and last-active times, no IP (only hashes are stored, data-model §4)
- **D-279** Frontend: `http.ts` hands `STEP_UP_REQUIRED` to the shells' `StepUpDialog` and retries once unchanged; `MFA_ENROLLMENT_REQUIRED` fires `tbv:mfa-enrollment` → `/account/security?enroll=1`; `/account/security` renders in the admin shell (Admin) or POS shell (Staff); `api.account` is live with `auth`
- **D-280** `NEXT_DIST_DIR` (optional) gives a second `next dev` its own output folder, e.g. a live walk-through beside the usual dev server

## Phase B3: inventory, uploads, barcode (D-281–D-290)
- **D-281** B3 prompt vs contract: contract paths and vocabulary (`products:*`, presign + `/api/uploads/[uploadId]/complete`, `/api/availability/check`, page/pageSize with `total`, `mode`/`status` filters); presigned **POST** at **5 MB** (S3 enforces size) over the prompt's PUT at 10 MB; new `uploads:create` (route) + the kind's permission (handler); table in api-contract §5 #20–#23
- **D-282** `GET /api/products/[id]/availability` and `POST /api/availability/check` ship in B3 (prompt), not B5; same pure `checkCart`/`freeByDay` maths on the stored bookings; the `availability` service goes live with `products`
- **D-283** Optimistic lock: body `version` (contract) and `If-Match` (prompt) both accepted and must agree (else 400); GET/PATCH return `ETag: "<version>"`; the products service sends both
- **D-284** Storage: S3 in production (`AWS_REGION`, both buckets, `PUBLIC_ASSET_BASE_URL` now required; `S3_ENDPOINT` for R2/MinIO); raw uploads in the **private** bucket's `tmp/`; outside production with no buckets a local folder (`.data/storage`) behind dev-only `/api/dev/storage/*` with signed policies; tests use an in-memory store
- **D-285** Images: magic bytes must match the presigned type, sharp decode as that format, ≤ 40 MP; re-encoded to WebP q82, auto-oriented, ≤ 2400 px, first frame, no EXIF/GPS/XMP/ICC; 16 px WebP placeholder; raw object always deleted
- **D-286** `DELETE /api/products/[id]` (prompt, no UI): new Admin `products:delete` + step-up; archives by default (`PRODUCTS_HAVE_BOOKINGS` unless confirmed); `?hard=true` only when no order, booking or wishlist names it (new `PRODUCT_IN_USE`), then its photos are deleted
- **D-287** `GET /api/products/labels?ids=` (prompt, ≤ 100, label fields only, order kept) + `products.labels()`; the labels page keeps `list({ ids })` (it also needs search results in the same shape)
- **D-288** Product photos on create/PATCH: the product's current images are kept as they are (seed paths too); new ones must be `products/<32 hex>.webp` under the public base and exist in the bucket, else `UPLOAD_INVALID`; placeholder taken from the Upload row (1 h)
- **D-289** Staff's out-of-service PATCH may also carry `confirmFutureBookings` (else they could never take a booked item out of service)
- **D-290** Product audit: one transaction with the change; `product.price` (sale, rental, unit, cost), `.deposit`, `.stock`, `.buffer` with before/after; status actions with the reason; `product.update` names other fields; stock/status/buffer/rentable changes bump `availabilityRev`; a merged PATCH re-runs the form's cross-field rules

## Phase B4: customers, encrypted (D-291–D-297)
- **D-291** Encryption scope (prompt over contract): phone, email, address, ID-proof keys AES-256-GCM with AAD `customer:<id>:<field>`; name, measurements, notes plaintext; search = name contains, whole phone (last 10) or email exact on blind indexes, no partial phone
- **D-292** ID proofs: JPG/PNG/PDF (WebP dropped), 5 MB; images re-encoded to WebP without metadata, PDFs refused with scripts/launch/attachments; customer-scoped presign route (prompt) beside the generic one; finalise takes `fileName`
- **D-293** Masked by default (`•••• 3456`, `a•••@domain`, `contactMasked`); new `customers:read_pii` (Admin, Staff) for `GET …/contact`; ID-proof links need `id_proof_view` + `read_pii`; each reveal is a critical audit row written first; Contact card gets Show / loads full values for Edit; mocks stay unmasked
- **D-294** `phoneIndex` unique (prompt; supersedes D-244); `legacyPhoneIndex` for duplicates that predate B4 (the older record keeps the unique one); plaintext `phoneKey` removed
- **D-295** Erasure: Admin + step-up; refused with a booking reserved/out, a balance due or a deposit held; personal fields, ID files, pickup ID notes and kiosk-wishlist name/number go; orders, bookings, payments kept until `retainUntil` = now + `settings.privacy.financialRetentionYears` (new, default 8, no UI yet); repeat = 204
- **D-296** Migration `npm run db:encrypt-customers` (oldest first, one atomic update per customer, idempotent, resumable, `--dry-run`); the seed inserts the pre-B4 shape and runs it
- **D-297** Merge: contract path + `customers:merge` + step-up; survivor keeps its contact and fills gaps (a second, different number is dropped); ID proofs re-sealed; histories joined; duplicate becomes a `mergedInto` tombstone (404)

## Phase B5: booking engine, payments (D-298–D-316)
- **D-298** B5 prompt vs contract: contract paths and vocabulary (`/api/orders`, `/api/orders/quote`, `/api/orders/[id]/{payments,refunds,void}`, per-action `/api/bookings/[id]/{pickup,return,extend,cancel,complete,dates}`; `orders:*`/`bookings:*`; `availabilityRev` for the prompt's `bookingVersion`; payment kinds + `direction` for the prompt's types; `takenBy`; 409 `IDEMPOTENCY_KEY_REUSED` for 422, D-235); the prompt's `/transition` is a server `TRANSITIONS` table behind those routes; `/api/calendar` is `GET /api/bookings?from&to` (the calendar's existing call)
- **D-299** Checkout = one transaction: `$inc availabilityRev` on each product (sorted), re-price and re-check through the session, then orders, booking, payments, receipt, counters, audit; withTransaction retries write conflicts; 201 with the bills; loser 409 `BOOKING_CONFLICT` "… is no longer available for these dates"
- **D-300** Order lock: every payment, refund, void and booking action `$inc Order.ledgerRev` first in its transaction, so racing payments/refunds can't both pass a balance check; `Order.opKeys` keeps the last 100 actor+Idempotency-Keys so a crash re-run answers with the current state instead of acting twice
- **D-301** `$jsonSchema` (+ `$expr` window check) validators on `bookings` and `payments` (integers via `multipleOf: 1`, enums, required fields, `blockedUntil ≥ blockedFrom`); applied by `db:indexes`, the seed and the server tests
- **D-302** Cancelling a booking is Admin-only (prompt, stricter; supersedes D-144's Staff-before-start rule); a cancel that refunds money also needs `orders:refund` and a step-up
- **D-303** `POST /api/orders/quote` answers totals per bill + `minPayNow` + per-line availability with the next free start (prompt, additive); it never throws on availability; RL 120/min; `orders.quote()` in the service (no screen yet)
- **D-304** Booking photos: `uploadPhoto` → presign/complete → `{ key, url }`; forms save keys; the server accepts only `booking-photos/<hex>.webp` this user completed (Upload row, 1 h); responses presign 15-minute links
- **D-305** A sale that takes the last unit leaves `stockQty` 0 (model min 0; edit validators still need 1+); decrements are guarded (`$gte qty`)
- **D-306** Early pickup stores `Booking.pickedUpOn`; the model starts every line's window there; taken under TX+L (re-checked) like an extension
- **D-307** `Order.status` is derived from the ledger and re-stored in each money transaction (list filter); never set from input
- **D-308** Counters `<series>:<store year>` as Settings and the seed read them; sale invoices first raise `invoice:<year>` to `settings.invoice.nextNumber − 1`, then `$max` the stored next number
- **D-309** Checkout `wishlistCode`: a stored Wishlist must be open (claimed here, `orderId` set) or claimed by this user without an order, else `WISHLIST_CLAIMED`; a code not in MongoDB (dev store until B6) is accepted unlinked
- **D-310** T7a (cleaning over → completed) runs lazily before booking reads, at most once a minute per instance, each in its own transaction under the order lock, audited as the system; B7's cron calls the same function
- **D-311** Error codes where mock and contract differ: backdated return → `BACKDATE_NOT_ALLOWED` (contract; mock said FORBIDDEN); inactive "Closed by" → `VALIDATION_FAILED` on `salesStaffId` (mock; contract said FORBIDDEN)
- **D-312** Void (E26) refuses a bill whose bookings are out, back or completed; cancels its reserved bookings (`store_error`); no stock restore for a sale; refunds stay explicit
- **D-313** T2 date edit re-prices per-day lines pro rata of the snapshotted `lineTotal` (OQ-19); per-rental lines keep theirs; Staff forward only
- **D-314** Orders snapshot `termsVersion` from StoreSettings at commit; the client's value is ignored
- **D-315** `apiRoute({ idempotent })` may be a function: return/extend `dryRun` needs no key
- **D-316** Booking/order lists filter and page in MongoDB (count + skip/limit); `due` filters are array queries; money is computed for the page only

## Staff: phone, WhatsApp invites, delete (D-320–D-322)
(Numbered from D-320 because B4 was taking D-291 onwards at the same time.)
- **D-320** Invites (new and resent, not reset links) also go out on WhatsApp through Meta's WhatsApp Business Cloud API as an approved template (`{{1}}` name, `{{2}}` store, `{{3}}` link). Optional env (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`); never blocks the invite; `InviteLink.whatsapp` = `sent | failed | off`; when not sent the screen offers a `wa.me` "Open WhatsApp" button with the message filled in
- **D-321** `DELETE /api/users/[id]` (Admin, step-up): not yourself, never the last active admin (inside the transaction). Never accepted → row deleted. Otherwise a tombstone: name kept for sales/bookings history; email → `deleted-<id>@deleted.invalid`, phone/password/MFA/token erased, `deactivated`, sessions revoked, `deletedAt`; gone from every list and admin action (404); the email can be invited again. Audited `user.delete` without personal data
- **D-322** Staff `phone` is required on invite: `+`, country code, 8–15 digits (WhatsApp needs the full international number); optional on the model for accounts made earlier. No edit UI yet

## B6 kiosk pairing, catalogue, wishlists (D-323–D-333)
- **D-323** Wishlist phone sealed like a customer's: AES-GCM bound to `wishlist:<id>:phone` + the customers' phone blind index (`phoneIndex`); plaintext `phone`/`phoneKey` gone from the model. The POS queue shows `•••• 3456`; the full number only comes with `GET /api/wishlists/[code]` (audited). Erasing a customer clears matching lists by the index
- **D-324** Device cookie `tbv_device`: 256-bit token, httpOnly, `SameSite=Strict`, Secure over https, 400 days, set twice with `Path=/kiosk` and `Path=/api/kiosk` (the prompt's scope; stricter than the contract's `Path=/`). Pairing code = 8 digits (contract; the prompt's "8 characters"), stored as an HMAC with `HASH_PEPPER`, single use by one conditional update
- **D-325** Added `POST /api/devices/[id]/code` (Admin, step-up): a new code for an existing kiosk (code ran out, or a replacement tablet). Pairing with it replaces the token, so the old tablet stops
- **D-326** Claiming a list you already claimed (no order yet) succeeds again, so staff can reopen it by code after clearing the cart; anyone else still gets `WISHLIST_CLAIMED`
- **D-327** `wishlistTtlHours` defaults to 2 (the B6 prompt) instead of 24; still a setting (1–168, API only). A store that saved 24 keeps it
- **D-328** Pairing throttle: 5 tries per IP per 15 min (contract) plus 60 per 15 min across all IPs (added, against spread-out guessing)
- **D-329** Prompt vs contract, contract kept: `/api/devices*` and `/api/devices/pair` (not `/api/kiosk/devices`, `/api/kiosk/pair`), `catalogue`, availability `{ from, to, status }` (not `{ available }`), staff lookup on `wishlists:handle` (not `bookings:create`), name + phone + mode required on wishlists (D-184, D-185; the prompt had phone optional)
- **D-330** `session_or_device` routes try a valid device cookie before a session (a signed-in person on a paired tablet still acts as the kiosk). Background polls send `X-TBV-Background: 1` and don't count as session activity (the POS wishlist queue)
- **D-331** Kiosk exit PIN: 5 wrong within 15 min lock that kiosk (or previewing Admin) for 60 s from the fifth; a right PIN clears the count; every try audited without the PIN. No PIN set → every try is `INVALID_PIN` with a "set one in Settings" message
- **D-332** Every wishlist code lookup is audited (`wishlist.lookup`, success or failure) with the list's id, never the typed code; misses limited to 30 per staff member per 15 min, after which even a real code answers `RATE_LIMITED`
- **D-333** `/kiosk/pair` moved to its own route group `(kiosk-pair)`; the `(kiosk)` layout now calls `requireDeviceOrAdmin()` (live). Devices go live with the `kiosk` service (no separate switch)

## B7 invoices, PDFs, email, reminders, reports, audit API (D-334–D-342)
- **D-334** Invoice PDFs render on the server with `@react-pdf/layout` + `@react-pdf/render` + `pdfkit` from plain nodes (no React reconciler: React's server build can't run it), Geist (OFL) for ₹; stored in the private bucket; `GET …/invoice` → 303 to a 5-minute signed URL (JSON with `Accept`); the number is the order's own, a regeneration overwrites and issues nothing; ligatures off so copied text reads right
- **D-335** Emailed documents are a 7-day signed link (`/api/documents/[token]`, HMAC with a DATA_ENCRYPTION_KEY subkey, names one `documents/` key) to a private copy made for that email; each open → fresh 5-minute URL; never attached (the prompt; contract said attached)
- **D-336** Counters without yearly reset use one continuous `<series>:all` (settles D-308): numbers without a year can't restart in January
- **D-337** Reports keep the contract's five endpoints; the prompt's seven names map onto them; revenue/items/late fees/staff are aggregation pipelines; balances use the invoice maths per booking over bookings that can still owe or hold a deposit (found by query + a deposit-ledger aggregation)
- **D-338** `GET /api/audit` pages by an opaque `(at, _id)` cursor (prompt) instead of page numbers, `limit` ≤ 100; filters: actor, actor type, action (`x.*` prefix), entity + id, outcome, store days
- **D-339** Daily job `GET`/`POST /api/cron/daily` (Bearer `CRON_SECRET`, constant time), hourly Vercel Cron, acts once per store day from 09:00; once-only emails claim `EmailLog.dedupeKey` before sending (+ Resend `Idempotency-Key`); failed sends retried ≤ 3 by later runs; a crash-stuck `queued` row is never resent; windows: pickup 1–2 days ahead, return due tomorrow (or today), overdue ≥ 1 day, thank-you within 7 days
- **D-340** New-device sign-in alert: `User.knownDevices` holds ≤ 10 keyed hashes of "Browser on OS"; the first sign-in is silent; a new one emails `new-sign-in`; never blocks sign-in
- **D-341** In development without `RESEND_API_KEY`, emails go to `.data/outbox/` (html + json); never in test or production
- **D-342** Booking confirmation after checkout and cancellation notice after cancel, after the response, once per booking; the POS/invoice email modal's masked customer address means "the customer's own" (service layer drops it, the server fills it in)
- **D-343** No TOTP / two-step sign-in (owner): password-only sign-in for Admin and Staff; a first sign-in on a password nobody changed (`passwordChangedAt` empty, e.g. the seed) gets `mustChangePassword`, only `session:self` routes (`403 PASSWORD_CHANGE_REQUIRED`) and `/account/security?first=1` until it changes it, then never again; step-up stays, password only
- **D-345** Sign-in is never paused in local development (owner): with `NODE_ENV=development`, `login.ts` skips the per-email/IP throttle and the 10-failure lock; production and tests keep both
- **D-344** "How to get access" (`/signup`) is a request form (name, email, optional note, no links): `POST /api/access-requests` always `202`, emails every active admin unless the email already has an account, 5/IP/hour and 1/email/day; the email's button opens `/admin/staff?invite=1&name=&email=` with the invite form filled in. Nothing is stored; still no public sign-up (D-02)
- **D-346** *(length superseded by D-366)* Password policy (owner, replaces D-256): 8–128 characters with a capital, a number and a special character; email name part and breached passwords still refused; no common-word blocklist; sign-in doesn't check the format

## B8 security tests, monitoring, hardening, backups (D-347–D-365)
- **D-347** Rate-limit clock pinned mid-window in server tests (`setRateLimitClock`); fixed windows made counting tests flaky at :00/:15/:30/:45
- **D-348** Structured JSON logs (`src/server/log.ts`): request id, routes as declared (no tokens from paths), redacted + scrubbed fields, safe `x-vercel-id` only; no `console` on the server (lint)
- **D-349** Alerts A1–A11 as log-drain rules (monitoring.md §3); tool not chosen yet
- **D-350** Audit log kept 2 years: TTL index on `at` (`AUDIT_RETENTION_DAYS`)
- **D-351** DB users from the models (`npm run db:roles`): `bv_app` find+insert only on append-only collections (auditlogs, payments, receipts, returnrecords), `bv_migrate` schema only, `bv_reports` read; production refuses privileged/anonymous users and creates no indexes or collections
- **D-352** Production `MONGODB_URI` must ask for TLS and `authMechanism=SCRAM-SHA-256`, never skip certificate checks
- **D-353** `DATA_ENCRYPTION_KEY` rotation: `v<n>` ciphertexts, `_VERSION` + `_PREVIOUS`, blind indexes and link MACs match either key, resumable full-scan `npm run db:rotate-data-key`
- **D-354** ASVS 4.0.3 Level 2 is the review baseline (258 requirements)
- **D-355** CI security job: npm audit (high), audit signatures, SBOM, gitleaks 8.30.1, Semgrep 1.183.0 ERROR; no CodeQL
- **D-356** Generated permission matrix over every route × caller (`b8-matrix`), declarations pinned in `docs/backend/route-matrix.md`
- **D-357** Step-up to invite an Admin or issue a reset link; always-on step-up checked before parsing
- **D-358** Password pepper: argon2 `secret` from `HASH_PEPPER`, `p1:` hashes, old ones upgraded at sign-in
- **D-359** Phone/email customer searches by `POST /api/customers/search`; GET refuses them
- **D-360** Idle timeout 30 min for Staff too (ASVS 3.3.2; supersedes Staff part of D-255)
- **D-361** Breached password found at sign-in → `passwordBreachedAt`, must change it first (`passwordChangeReason: 'breached'`)
- **D-362** Dev wishlist routes 404 on any Vercel production deployment
- **D-363** Double-booking detector: `overbooked` / `late_return` / `short`; hourly in the cron (`booking.overbooked`), `npm run db:check-overbookings`
- **D-364** Every JSON API answer has `Content-Disposition: attachment; filename="api.json"`
- **D-365** ASVS 2.1.1, 2.1.9 (D-346), 4.3.1 (D-343) and 6.4.2 (KMS) left for the owner, fixes ready
- **D-366** Passwords at least 12 characters (owner, ASVS 2.1.1; supersedes D-346's 8); capital, number and special character still required; existing passwords still sign in
- **D-367** Daily job called once a day by Vercel Cron at 04:00 UTC (09:30 India), not hourly (owner; supersedes the hourly part of D-236, D-339, D-363); the 09:00 store-time guard stays
- **D-368** bcrypt (cost 12) replaces argon2id for passwords and the kiosk PIN (owner); passwords pre-hashed with HMAC-SHA256(pepper) → base64 (no 72-byte truncation, pepper kept, `p2:`); argon hashes never verify (pre-launch: re-seed); supersedes the argon parts of D-230, D-241, D-358
- **D-369** No mocks: services live only; mock services/auth, dev wishlist store, API-mode switches, demo pairing and dev drawer deleted; seed data in `scripts/seed/`; `check:checkout`/`check:bookings` and Puppeteer flows removed
- **D-370** Seed refuses production: NODE_ENV/VERCEL_ENV, `bridal_vault`, production users, production-looking names; allow-list fails closed (`--allow-db=<name>`); dev DB `bridal_vault_dev`
- **D-371** Playwright on the real backend: in-memory replica set + `next dev` (bootstrap → seed → auth → flows/audit), Fast Refresh socket muted; staging via `E2E_BASE`; CI `e2e` job
- **D-372** One API error path: 401/step-up/password change as before, 403 on writes → permission toast, 409 → Reload, 400/422 field map, 429 retryAfter (GET retried once ≤ 10 s)
- **D-373** Screen-state audit by `page.route()` stubs in the test (replaces `?scenario=`)
- **D-374** `TRUST_PROXY=true` enforced on Vercel; `AUTH_TRUST_HOST` unused (Auth.js only sees requests built from APP_URL)
- **D-375** `migrate.yml` runs `db:indexes` as `bv_migrate` after CI on `main` (staging → production with reviewer), beside Vercel's deploy; changes additive first
- **D-376** No admin 2FA at go-live (D-343 kept): admin sign-in + step-up test; "every admin set their own password" + owner sign-off on ASVS 4.3.1
- **D-377** "Released" only after go-live.md's owner rows; `npm run go-live:check` for the readable checks
- **D-378** Files on **Cloudinary**, not S3 (owner): `public` = `upload` type, `private` = `authenticated`; `.webp` → image, else raw; signed direct uploads to `tmp/`; private reads by expiring download links; `CLOUDINARY_*` env; daily cron sweeps `tmp/` (1 d) and `documents/sent/` (8 d); `infra/s3` removed; `npm run cloudinary:upload` CLI; no GuardDuty/SSE-KMS, PDF downloads named by key
- **D-379** Production `connectDb()` sets `authMechanism: SCRAM-SHA-256` itself; the URI may leave it out but never ask for another (supersedes D-352's URI requirement)
- **D-380** Owner: stay on the Atlas free/Flex cluster for now; `MONGODB_SHARED_TIER=true` allows SCRAM-SHA-1 (TLS) and a `readWrite@<db>` user, logs `db.shared_tier`; remove after M10+ with `bv_app`
- **D-381** Pages send their first data with the HTML: a page runs its screen's first GET routes in-process (`routeJson()`, same `apiRoute` checks) and passes the promises to `<QuerySeed>`; `useQuery` reads a seed only when the cache is empty (revisits keep cached data + background refresh); a failed seed falls back to the client request; the dashboard shows its own loading state while seeds stream (`<Seeded>`), other screens their `loading.tsx`; `x-tbv-seed: off` turns seeding off for one request (state audit)
- **D-382** Customer messages move from email to **WhatsApp** (Meta Cloud API, Graph v27.0 pinned): bills with the PDF, payment received, pickup/return/overdue reminders, return completed, cancelled; UTILITY templates only; staff emails stay; customer emails only as an opt-in fallback (Settings › WhatsApp, off by default)
- **D-383** Owner: the thank-you / review-request email is **removed** with its `emailSender.reviewUrl` setting (supersedes D-202); it is promotional, so it can't be a UTILITY WhatsApp message either
- **D-384** Owner: stay on **Vercel Hobby**; an **external scheduler** (cron-job.org) calls `POST /api/cron/notifications` every 5 min and `/api/cron/reminders` hourly with the `CRON_SECRET` bearer; the Vercel daily cron also runs both as a safety net
- **D-385** A WhatsApp send whose outcome is unknown (timeout, crash during the call) is **never auto-retried**: it waits 15 min for a status webhook carrying our id (`biz_opaque_callback_data`), else fails as "check before resending"; refusals (5xx, rate limits, connection refused) do retry 1/5/15/60 min, 5 attempts
- **D-386** WhatsApp consent: POS checkbox (consent with the order), customer page toggle (admin source), STOP and the Settings opt-out words opt out at once and cancel queued messages; numbers become E.164 with libphonenumber-js and the store's default country; a different WhatsApp number is a sealed field
- **D-387** Outside Vercel production (`VERCEL_ENV`), the Meta provider sends only to `WHATSAPP_TEST_ALLOWLIST`; the default provider outside production is `console` (masked log + `.data/outbox`)
- **D-388** Meta's webhook: `apiRoute` auth `webhook` checks `X-Hub-Signature-256` (HMAC-SHA256, app secret, constant time) on the raw body before parsing; a `webhook` principal holds only `webhooks:whatsapp`; no Origin check; statuses only move forward
- **D-389** `src/lib/billing.ts` is the one amounts module (façade over `invoiceTotals` and the rental-fee maths, plus late fees accrued as of a day); late-fee callers import it; the brief's names differ from the repo (react-pdf not Puppeteer, `src/server/env.ts`, `settings:write`, TBV/BK/RCP numbers)
- **D-390** Quiet hours (default 21:00–09:00) hold **every** customer message, bills included, until they end; pickup and return reminders 1 day before at 10:00; overdue daily ×7 then every 3 days, 10 at most; all configurable
