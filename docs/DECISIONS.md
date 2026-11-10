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
- **D-24** jsPDF for v1 PDFs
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

