# State audit (Phase 10)

Every screen in [screen-inventory.md](../01-analysis/screen-inventory.md), checked for the six states the release brief names. Run on a production build in mock mode, 2026-11-14.

**Result: green.** 44 inventory screens + 3 new system pages. Every state that can occur exists and follows the shared pattern below. Nine gaps were found and fixed (list at the end). Not-built screens (AD-07, AD-10, K-01 real pairing, P-04 as a route) are open items from earlier phases, not audit failures; their in-place fallbacks are covered.

## The shared pattern (what "consistent" means here)
| State | Pattern | Detected by |
|---|---|---|
| **L** loading | First load: a skeleton mirroring the layout inside `role="status" aria-busy="true" aria-label="Loading …"`. Later loads keep rows on screen, dimmed and `aria-busy` (`refreshing`). Actions: the button's own spinner + `loadingText`. | `[aria-busy="true"]` under `?scenario=slow` |
| **E** empty | `EmptyState` (`data-state="empty"`): icon, title, one sentence, the next action. A filtered list says "No match" and offers Clear filters. | `[data-state="empty"]` under `?scenario=empty` |
| **X** error | `EmptyState tone="error"` or `Alert tone="error"` (`role="alert"`), `errorMessage()` text, **Try again**. Partial failures stay in their panel; the rest of the screen works. Unhandled crashes: `error.tsx` (D-214). | `role="alert"` + a Try again button under `?scenario=error` |
| **O** offline | Admin and POS: the global `OfflineBanner` says what's disabled; save/money buttons are disabled with `disabledReason` ("You’re offline. This needs a connection."); loaded data stays. Kiosk: a calm line, loaded pieces stay browsable. Auth: "No connection" alert on submit. | The network dropped after load (`context.setOffline`) |
| **403** permission denied | The proxy sends signed-out people to `/login?next=…`, staff on admin-only screens to `/unauthorized` (S-01), unpaired tablets to `/kiosk/pair`. On shared screens Staff never see admin-only actions (`RoleGate`); the API enforces every rule anyway. | Permission tests (cookie per role) |
| **C** conflict | The error code's `details` rendered in place: the field (`DUPLICATE_*`), a banner with the way forward (`STALE_VERSION` → Load the latest version), the conflicting windows and next free dates (`BOOKING_CONFLICT`). Nothing is lost: the cart, form or dialog stays. | `?scenario=conflict` saves, data-driven conflicts in the flows |

Evidence key: **auto** = `e2e/audit/states.spec.ts` · **flow** = `e2e/flows/*` · **sr** = `e2e/audit/screen-reader.spec.ts` · **e2e** = the older puppeteer scripts in `scripts/e2e` (named) · **code** = reviewed in the component · — = can't occur on this screen · ⛔ = screen not built.

## Results
### Auth and system
| ID | Screen | L | E | X | O | 403 | C | Result |
|---|---|---|---|---|---|---|---|---|
| A-01 | Login | code (button spinner) | — | sr (generic "We couldn’t sign you in", focused) | sr ("No connection", **fixed**) | proxy: signed in → role home | 2b e2e (5 failures → countdown lock) | ✅ |
| A-02 | Setup | code | n/a → "already set up" card | code (bad token, field errors) | code (useFormAlert NETWORK) | — | — | ✅ |
| A-03 | Accept invite | auto | — | auto (`?mock=server-error`); expired / used / invalid in `TokenStatus` | code | proxy | — | ✅ |
| A-04 | Forgot password | code | — | code (rate limit countdown) | code | — | — | ✅ |
| A-05 | Reset password | auto | — | auto; expired / used / invalid | code | — | — | ✅ |
| A-06 | How to get access | — | — | — | static | — | — | ✅ |
| S-01 | Access denied | — | — | auto (6 admin-only routes as Staff) | static | is the 403 | — | ✅ **fixed** (buttons overflowed the card; home action is now a link) |
| S-02 | Not found | — | — | auto (axe) | static | — | — | ✅ **fixed** (no h1) |
| E-500 | Error (`error.tsx`, `global-error.tsx`) | — | — | Try again + home; digest as reference | offline wording when offline | — | — | ✅ new (D-214) |
| E-OFF | `/offline` | — | — | — | is the offline page | — | — | ✅ new |
| E-MNT | `/maintenance` | — | — | — | — | — | — | ✅ new; `MAINTENANCE_MODE=1` → 503 on every page |

### Admin
| ID | Screen | L | E | X | O | 403 | C | Result |
|---|---|---|---|---|---|---|---|---|
| AD-01 | Dashboard | auto | auto ("A quiet day") | auto; stale-data alert when a refresh fails | auto (banner + "Showing the last figures we loaded") | auto (Staff → 403) | e2e bookings.mjs (return-collision alert) | ✅ |
| AD-02 | Inventory | auto | auto | auto | auto (bulk actions disabled) | auto | code (`PRODUCTS_HAVE_BOOKINGS` second confirm, E19) | ✅ |
| AD-03 | New product | auto | — | auto **fixed** (categories/settings failing left "Loading categories…" forever) | auto (save and uploads disabled) | auto | flow (duplicate barcode on the field) | ✅ |
| AD-04 | Product detail | auto | code (no bookings, no photos) | auto; availability tab **fixed** (hung on missing store settings) | auto | proxy rule (as AD-02) | auto via AD-04e (stale version) | ✅ |
| AD-04e | Edit product | auto | — | auto | auto | proxy | auto (`STALE_VERSION` banner, Load the latest version) | ✅ |
| AD-05 | Labels | auto | code (none selected) | auto; some ids gone (code) | auto | proxy | — | ✅ |
| AD-06 | Staff | auto | auto | auto | auto | auto | code (own role/status disabled with the reason, D-81; a server `LAST_ADMIN` message shows in the confirm dialog, which stays open) | ✅ |
| AD-07 | Kiosk devices | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ | not built (open item) |
| AD-08 | Settings | auto | — | auto | auto (save disabled) | auto | auto (`STALE_VERSION`) | ✅ |
| AD-09 | Reports | auto | auto (per panel) | auto (per panel, retry) | auto (CSV disabled) | auto | — | ✅ |
| AD-10 | Audit log | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ | not built (open item) |
| AD-11 | Bookings | auto | auto | auto (list); calendar view **fixed** (blank on error) | auto | Staff allowed (D-140); auto: admin items hidden | — | ✅ |
| AD-11d | Booking detail | auto | code (no notes, no payments) | auto | auto (every action disabled with the reason) | Staff allowed; admin-only actions hidden (code) | e2e bookings.mjs (balance due, extension conflict, late-return collision) | ✅ |
| AD-11i | Booking invoice | auto | e2e reports-docs.mjs (nothing paid → booking slip) | auto; order failed → prints without the tax split (code) | auto (Email disabled, Print works) | Staff allowed | — | ✅ |
| AD-12 | Customers | auto | auto | auto | auto | Staff allowed | — | ✅ |
| AD-12d | Customer profile | auto | code (no bookings / measurements / ID proofs) | auto | auto (edits disabled with the reason) | Staff allowed; ID-proof delete Admin only | code (`DUPLICATE_PHONE` on save) | ✅ |
| AD-13 | Email preview | auto | — | auto; unknown template → 404 | auto (test send disabled) | proxy | — | ✅ |

### POS
| ID | Screen | L | E | X | O | 403 | C | Result |
|---|---|---|---|---|---|---|---|---|
| P-01 | Register | auto | auto ("Scan or search to start") | auto; unknown barcode (sr) | auto (checkout and new customers disabled, cart kept) | auto (signed out → login) | flow (lost race E1: conflict shown, cart kept) | ✅ |
| P-02 | Kiosk queue + loader | code | code (empty queue) | e2e pos-queue.mjs (not found, expired) | code (disabled offline) | as P-01 | e2e pos-queue.mjs (`WISHLIST_CLAIMED`, "asked first") | ✅ |
| P-03 | Checkout (on P-01) | code (button locked) | — | code (payment / validation in the panel) | code (submit disabled, cart kept) | — | flow (`BOOKING_CONFLICT`) | ✅ |
| P-04 | Order receipt | confirmation on P-01: code (skeleton) | — | code ("saved, but didn’t load here" + Try again) | code (email disabled) | — | — | ✅ on the register; `/pos/orders/[id]` ⛔ (open item) |
| P-05 | Orders | auto | auto | auto | auto | auto | — | ✅ |
| P-06 | Bookings (POS) | auto | auto | auto | auto | auto | — | ✅ |
| P-07 | Booking detail (POS) | auto | code | auto | auto | auto | as AD-11d | ✅ |
| P-08 | Pickup dialog | code | — | code (wrong item, ID check) | code **fixed** (Confirm disabled when the network drops) | — | e2e bookings.mjs (`PICKUP_BALANCE_DUE`, too early) | ✅ |
| P-09 | Return dialog | code ("computing fees") | — | code (refund > held) | auto **fixed** | — | e2e bookings.mjs (next-booking collision) | ✅ |
| P-10 | Extend dialog | code ("Checking availability…") | — | code | code **fixed** | — | e2e bookings.mjs (latest possible end) | ✅ |
| P-11 | Cancel dialog | code | — | code (refund > paid) | code **fixed** | Staff: reserved only (code, D-144) | code (`INVALID_TRANSITION`) | ✅ |
| P-12 | Rental calendar | auto | code ("Nothing this month") | auto **fixed** (blank on error) | auto | auto | — | ✅ |
| P-13 | Customers (POS) | auto | auto | auto | auto | auto | — | ✅ |
| P-14 | Customer detail (POS) | auto | code | auto | auto | auto | as AD-12d | ✅ |

### Kiosk
| ID | Screen | L | E | X | O | 403 | C | Result |
|---|---|---|---|---|---|---|---|---|
| K-01 | Pair device | — | — | — | — | auto (no device → here) | — | mock "Use as a demo kiosk" only; code entry ⛔ (open item) |
| K-02 | Attract | code (loading.tsx) | code (no featured → wordmark) | code | auto ("We’re offline for a moment") | auto | — | ✅ |
| K-03 | Catalogue | auto | auto | auto | auto **fixed** (said nothing until a filter failed) | auto | — | ✅ |
| K-04 | Product detail (layer) | e2e kiosk.mjs | — | e2e kiosk.mjs (removed product) | code (opens from cache, date check disabled) | — | — | ✅ |
| K-05 | Wishlist (drawer) | e2e kiosk.mjs (sending) | e2e kiosk.mjs | e2e kiosk.mjs (items gone, removed and said) | code (list kept, send disabled) | — | — | ✅ |
| K-06 | Wishlist handoff | — | — | code (expired, not a code) | — | auto | — | ✅ |

## Fixed in this phase
1. **Store settings failure hung screens** (bookings calendar blank, product availability tab skeleton forever): `StoreProvider` now exposes `error`; `StoreSettingsError` shows the error with Try again.
2. **New product** stuck on "Loading categories…" when categories or settings failed: an error banner with Try again; the select is `aria-busy` while loading.
3. **403 screen**: two large buttons overflowed the card (label clipped, icon over the border); stacked full width, and the home action is a `ButtonLink` (D-110).
4. **404 page** had no h1; rebuilt on `SystemPage` with 500, offline and maintenance pages (D-214).
5. **Kiosk catalogue offline** said nothing until a filter change failed; it now shows a calm offline line at once.
6. **Booking dialogs offline** (pickup, return, extend, cancel, cleaned, payment, refund): Confirm now turns off with the reason when the network drops mid-dialog, like checkout. `ConfirmDialog` gained `confirmDisabledReason`.
7. **Login offline** signed in (mock) and then hit a browser error page; mock auth now fails with "No connection" like the real call would (D-223).
8. **API 401** had no screen reaction; it now re-checks the session and shows the session-expired modal (D-225).
9. **Search fields** showed two clear (×) buttons (browser + ours); the browser's is hidden.

## How to re-run
`npm run audit` (real backend since go-live, D-371/D-373). Before opening each screen the sweep stubs its own API answers with `page.route()`: held 3 s (loading), a 500 envelope (error), the real answer with its rows removed (empty), or a 409 `STALE_VERSION` on save (conflict). It drops the network with `context.setOffline` and signs in per role with the real sessions saved by the `auth` project. (Phase 10 used the mock switches `?scenario=` / `?mock=`; they no longer exist.) A report per worker lands in `e2e/.reports/states-*.json`.
