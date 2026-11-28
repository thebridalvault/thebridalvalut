# Frontend data-dependency inventory

**This file is canonical for backend work (D-229).** It lists every place the finished frontend reads or writes data, the endpoint that will serve it, the permission that endpoint needs, and the phase that delivers it. Gathered on 2026-11-17 from these sources:
- the live branches of `src/services/*.ts`, cited as file:line
- the mocks in `src/services/mock/*.ts`
- `src/lib/auth/*`
- the stores in `src/stores/*`
- grep for `api.<resource>.<fn>` across `src/app` and `src/components`

Endpoint details (request schema, errors, flags) are in [api-contract.md §3](api-contract.md#3-endpoints-by-phase).

**Key**

| Symbol | Meaning |
|---|---|
| **K** | Sends an `Idempotency-Key` |
| *A/…* | The route exists under both `/admin/…` and `/pos/…` (the POS pages re-export the admin screens, D-212) |
| Op | R read, C create, U update, D delete, X action |

**Phase rule.** Phases follow the owner's list (D-250). A service turns live when its phase ships (`NEXT_PUBLIC_API_LIVE=<name>`, D-216) and auth is live (B1), because every non-public route needs a session. `availability`, `orders` and `bookings` turn live together in B5.

## 1. Service functions

### auth (`src/lib/auth/live.ts`, all 9 methods are stubs today) → B1 (sign-in, session, setup), B2 (invites, reset)
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `getSession` | GET `/api/auth/session` | R | → `Session \| null` | `mock.ts:156` | `public` | `SessionProvider` (all shells) |
| `signIn` | POST `/api/auth/login` | X | `LoginInput` (+ `mfaCode`, G-01) → `Session` | `mock.ts:161` | `public` | A-01 |
| `signOut` | POST `/api/auth/signout` | X | → void | `mock.ts:189` | `session:self` | UserMenu, S-01 |
| `getSetupStatus` | GET `/api/setup/status` | R | → `{ needsSetup }` | `mock.ts:193` | `public` | A-02 |
| `setup` | POST `/api/setup`, then `signIn` | C | `SetupInput` → `Session` | `mock.ts:199` | `public` | A-02 |
| `getToken` | GET `/api/invites/[token]?purpose` | R | → `TokenInfo` | `mock.ts:212` (checks at :143-149) | `public` | A-03, A-05 |
| `acceptInvite` | POST `/api/invites/[token]/accept`, then `signIn` | X | `AcceptInviteInput` → `Session` | `mock.ts:219` | `public` | A-03 |
| `requestReset` | POST `/api/password-reset` | X | `ForgotPasswordInput` → `{ sent }` | `mock.ts:236` | `public` | A-04 |
| `resetPassword` | POST `/api/invites/[token]/accept` (reset) | X | `ResetPasswordInput` → `{ email }` | `mock.ts:257` | `public` | A-05 |

### settings (`settings.ts`) → B2
| Function | Endpoint (file:line) | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `getPublic` | GET `/api/settings/public` (:22) | R | → `PublicSettings` | `mock/settings.ts:51` | `public` | `StoreProvider`: every admin and POS screen |
| `getPos` | GET `/api/settings/pos` (:23) | R | → `PosSettings` | :57 | `settings:read_pos` | /pos, *A/bookings/[id]* dialogs |
| `get` | GET `/api/settings` (:20) | R | → `StoreSettings` | :8 | `settings:read` | /admin/settings, /admin/settings/emails/[template], /admin/inventory/[id], ProductForm |
| `update` | PATCH `/api/settings` (:21) | U | `StoreSettingsUpdateInput` → `StoreSettings` | :15 | `settings:write` (↑ some sections) | /admin/settings |

### categories (`categories.ts`) → B3
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `list` | GET `/api/categories` (:20) | R | → `{ items: CategoryDTO[] }` | :26 | `categories:read` | /admin/inventory, /[id], /new, /[id]/edit, /admin/settings |
| `create` | POST `/api/categories` (:21) | C | `CategoryInput` → `{ category }` | :31 | `categories:write` | /admin/settings (CategoriesTab) |
| `update` | PATCH `/api/categories/[id]` (:22) | U | `CategoryInput` → `{ category }` | :41 | `categories:write` | same |
| `remove` | DELETE `/api/categories/[id]` (:23) | D | → void | :52 | `categories:write` | same |

### users (`users.ts`) → B2
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `directory` | GET `/api/users/directory` (:24) | R | → `{ users: StaffDirectoryEntry[] }` | :35 | `users:read_directory` | /pos (SalesStaffField) |
| `list` | GET `/api/users` (:25) | R | `{ status, role } & PageQuery` → `Paged<UserDTO>` | :45 | `users:manage` | /admin/staff |
| `create` | POST `/api/users` (:26) | C | `InviteUserInput` → `{ user, invite }` | :55 | `users:manage` | /admin/staff (InviteModal) |
| `update` | PATCH `/api/users/[id]` (:27) | U | `UpdateUserInput` → `{ user }` | :70 | `users:manage` (↑ role/status) | /admin/staff |
| `sendInvite` | POST `/api/users/[id]/invite` (:28) | X | `SendInviteInput` → `InviteLink` | :95 | `users:manage` | /admin/staff |
| `revokeInvite` | DELETE `/api/users/[id]/invite` (:29) | D | → void | :105 | `users:manage` | /admin/staff |

### products (`products.ts`) → B3 (availability read → B5)
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `list` | GET `/api/products` (:77) | R | `ProductListQuery` → `Paged<ProductDTO>` | :121 | `products:read` | /admin/inventory, /admin/inventory/labels, admin GlobalSearch, /pos (search; cart refresh by `ids`) |
| `get` | GET `/api/products/[id]` (:78) | R | → `{ product }` | :142 | `products:read` | /admin/inventory/[id], /[id]/edit |
| `create` | POST `/api/products` (:79) | C | `ProductCreateInput` → `{ product }` | :147 | `products:write` | /admin/inventory/new |
| `update` | PATCH `/api/products/[id]` (:80) | U | `ProductUpdateInput` (`version`) → `{ product }` | :158 | `products:write` / `products:set_out_of_service` | /admin/inventory/[id]/edit, ProductActions |
| `bulk` | POST `/api/products/bulk` (:81) | X | `ProductBulkInput` → `ProductBulkResult` | :178 | `products:write` | /admin/inventory, /[id] |
| `byBarcode` | GET `/api/products/by-barcode/[code]` (:82) | R | → `{ product }` | :205 | `products:read` | /pos ScanPanel, ProductForm uniqueness check |
| `facets` | GET `/api/products/facets` (:83) | R | → `ProductFacets` | :213 | `products:read` | /admin/inventory, ProductForm |
| `availability` | GET `/api/products/[id]/availability` (:84) | R | `{ from, to }` → `ProductAvailability` | :220 | `products:read` | /admin/inventory/[id] (timeline), /pos RentalDatesModal, P-10 |
| `uploadImage` | **XHR** POST `/api/uploads/product-images` (:56-74) → **presign + Cloudinary + complete** (G-13) | C | `File`, progress → `{ image: { url } }` | :252 | `uploads:product_image` | /admin/inventory/new, /[id]/edit (ImageUploader) |

### customers (`customers.ts`) → B4
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `list` | GET `/api/customers` (:30) | R | `{ q, filter } & PageQuery` → `Paged<CustomerListItem>` | :78 | `customers:read` | *A/customers*, admin GlobalSearch, /pos (CustomerPanel, CustomerQuickAdd, useOpenWishlist phone match) |
| `create` | POST `/api/customers` (:31) | C | `CustomerCreateInput` → `{ customer }` | :97 | `customers:write` | /pos CustomerQuickAdd |
| `get` | GET `/api/customers/[id]` (:32) | R | → `CustomerProfile` | :108 | `customers:read` | *A/customers/[id]* |
| `update` | PATCH `/api/customers/[id]` (:33) | U | `CustomerUpdateInput` → `CustomerProfile` | :114 | `customers:write` | *A/customers/[id]* ProfileCards |
| `duplicates` | GET `/api/customers/[id]/duplicates` (:34) | R | → `{ items: DuplicateSuggestion[] }` | :140 | `customers:read` | DuplicatesCard |
| `contact` **(B4)** | GET `/api/customers/[id]/contact` | R | → `CustomerContact` (full; audited) | mock unmasked | `customers:read_pii` | ProfileCards Contact card (Show, Edit) |
| `bookings` **(B4)** | GET `/api/customers/[id]/bookings` | R | `PageQuery` → `Paged<BookingSummary>` | ✓ | `bookings:read` | — |
| `uploadIdProof` | ~~fetch multipart~~ **B4:** POST `/api/customers/[id]/id-proofs/presign` → form POST to storage (`postForm`) → POST `/api/customers/[id]/id-proofs` `{ uploadId, kind, fileName }` (G-13 ✅) | C | `File, IdProofKind` → `{ idProof }` | ✓ | `customers:id_proof_upload` | *A/customers/[id]* |
| `idProofUrl` | GET `/api/customers/[id]/id-proofs/[proofId]` | R | → `{ url, expiresAt }` | ✓ | `customers:id_proof_view` + `customers:read_pii` | *A/customers/[id]* |
| `removeIdProof` | DELETE same | D | → void | ✓ | `customers:id_proof_delete` ↑ | *A/customers/[id]* |
| `merge`, `remove` **(B4)** | POST `/api/customers/[id]/merge`, DELETE `/api/customers/[id]` | U, D | `intoId` → `CustomerProfile`; → void | ✓ | `customers:merge` ↑, `customers:delete` ↑ | — (G-09) |

### availability (`availability.ts`) → B5
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `check` | POST `/api/availability/check` (:17) | R | `AvailabilityCheckInput` → `AvailabilityCheckResult` | `mock/availability-check.ts:8` (`checkCart`) | `availability:check` | /pos useCart (every line; every 30 s while rentals are in the cart) |

### orders (`orders.ts`) → B5 (PDF and email → B8)
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `create` | POST `/api/orders` (:56) **K** (key kept in the persisted cart) | C | `BookingCreateInput` → `CheckoutResult` | :71 | `orders:create` | /pos CheckoutPanel |
| `list` | GET `/api/orders` (:54) | R | `OrderListQuery` → `Paged<OrderSummary>` | :42 | `orders:read` | /pos/orders, admin GlobalSearch |
| `get` | GET `/api/orders/[id]` (:55) | R | → `{ order, payments, bookings }` | :58 | `orders:read` | /pos/orders OrderDrawer, *A/bookings/[id]/invoice*, /pos Confirmation |
| `addPayment` | POST `/api/orders/[id]/payments` (:59) **K** | X | `OrderPaymentInput` → `{ payment, balanceDue, receipt? }` | :233 | `orders:payment` | *A/bookings/[id]* PaymentDialog |
| `refund` | POST `/api/orders/[id]/refunds` (:60) **K** | X | `RefundInput` → `{ payment, order }` | :261 | `orders:refund` ↑ | *A/bookings/[id]* RefundDialog |
| `email` | POST `/api/orders/[id]/email` (:57) | X | `{ to?, receiptId?, document? }` → `{ queued, to }` | :217 | `orders:email` | *A/bookings/[id]/invoice*, /pos Confirmation (EmailDocumentModal) |
| `invoiceUrl` | builds GET `/api/orders/[id]/invoice?format&bookingId` (:48-51), a link and not a fetch | R | → URL | same fn | `orders:invoice_pdf` | *A/bookings/[id]/invoice* "Download PDF" |

### bookings (`bookings.ts`) → B5
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `list` | GET `/api/bookings` (:56) | R | `BookingListQuery` → `Paged<BookingSummary>` | :93 | `bookings:read` | /admin (RecentBookingsCard), *A/bookings*, /pos/calendar (pageSize 100), /admin/inventory/[id] history |
| `counts` | GET `/api/bookings/counts` (:57) | R | → `BookingCounts` | :100 | `bookings:read` | *A/bookings* tabs |
| `get` | GET `/api/bookings/[id]` (:58) | R | → `BookingDetailResponse` | :112 | `bookings:read` | *A/bookings/[id]*, invoice, BookingDrawer (/admin, /admin/inventory/[id]), /pos Confirmation, print receipts |
| `update` | PATCH `/api/bookings/[id]` (:59) | U | `BookingNotesInput` → detail | :118 | `bookings:notes` | *A/bookings/[id]* |
| `pickup` | POST `…/pickup` (:60) **K** | X | `PickupInput` → detail + payments | :129 | `bookings:pickup` | PickupDialog |
| `return` | POST `…/return` (:61) **K** (none on `dryRun`) | X | `ReturnInput` → `ReturnResult` / `{ quote }` | :165 | `bookings:return` | ReturnDialog |
| `extend` | POST `…/extend` (:62) **K** (none on `dryRun`) | X | `ExtendInput` → detail + quote / `{ quote }` | :271 | `bookings:extend` | ExtendDialog (dry run as query `extend-quote:`) |
| `cancel` | POST `…/cancel` (:63) **K** | X | `CancelInput` → detail | :345 | `bookings:cancel` | CancelDialog |
| `complete` | POST `…/complete` (:64) | X | `CompleteInput` → detail | :370 | `bookings:complete` | "Mark cleaned" |
| `uploadPhoto` | **fetch** multipart POST `/api/uploads/booking-photos` (:65-77) → **presign + Cloudinary + complete**, returns `{ key, url }` (G-13) | C | `File` → `{ url }` | :387 | `uploads:booking_photo` | Pickup and Return dialogs (`bookings/fields.tsx`) |

### dashboard, reports, emails → B7
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `dashboard.get` | GET `/api/dashboard` (`dashboard.ts:13`) | R | → `DashboardDTO` | :106 | `dashboard:read` (+ `read_money`) | /admin (polling) |
| `reports.revenue` | GET `/api/reports/revenue` (`reports.ts:44`) | R | `ReportQuery` → `RevenueReport` | :270 | `reports:read` | /admin/reports, /admin RevenueCard |
| `reports.items` | GET `/api/reports/items` (:45) | R | → `ItemsReport` | :274 | `reports:read` | /admin/reports |
| `reports.balances` | GET `/api/reports/balances` (:46) | R | → `BalancesReport` | :278 | `reports:read` | /admin/reports |
| `reports.overdue` | GET `/api/reports/overdue` (:47) | R | → `OverdueReport` | :282 | `reports:read` | /admin/reports |
| `reports.staff` | GET `/api/reports/staff` (:48) | R | → `StaffReport` | :286 | `reports:read` | /admin/reports |
| `reports.csv` | `http.text` GET `/api/reports/[name]?…&format=csv` (:49-53) | R | → `{ filename, text }` | :290 | `reports:read` | /admin/reports (G-12) |
| `emails.sendTest` | POST `/api/emails/test` (`emails.ts:17`) | X | `{ template, to }` → `{ queued, to }` | :15 | `emails:test` | /admin/settings/emails/[template] |

### kiosk and wishlists → B6
| Function | Endpoint | Op | Input → Output | Mock | Perm | Screens |
|---|---|---|---|---|---|---|
| `kiosk.settings` | GET `/api/kiosk/settings` (`kiosk.ts:31`) | R | → `KioskSettings` | :66 | `kiosk:read` | every /kiosk screen |
| `kiosk.catalogue` | GET `/api/kiosk/catalogue` (:32) | R | `KioskCatalogueQuery` → `Paged<KioskProductDTO>` | :82 | `kiosk:read` | /kiosk/catalogue |
| `kiosk.facets` | GET `/api/kiosk/facets` (:33) | R | → `KioskFacets` | :117 | `kiosk:read` | /kiosk/catalogue |
| `kiosk.featured` | GET `/api/kiosk/featured` (:34) | R | → `{ items }` | :133 | `kiosk:read` | /kiosk (AttractScreen, refreshes every 15 min) |
| `kiosk.product` | GET `/api/kiosk/products/[id]` (:35) | R | → `{ product }` | :144 | `kiosk:read` | /kiosk/catalogue detail layer |
| `kiosk.availability` | GET `/api/kiosk/products/[id]/availability` (:36) | R | `KioskAvailabilityQuery` → `KioskAvailability` | :153 | `kiosk:read` | DateCheck |
| `kiosk.createWishlist` | POST `/api/kiosk/wishlists` (:37) **K** | C | `WishlistCreateInput` → `WishlistCreated` | :169 (→ `/api/dev/wishlists`) | `kiosk:wishlist_create` | WishlistDrawer, /kiosk/wishlist/[code] |
| `kiosk.verifyExitPin` | POST `/api/kiosk/exit` (:38) | X | `{ pin }` → `{ ok }` | :189 | `kiosk:exit` | StaffDialogs |
| `wishlists.queue` | GET `/api/wishlists?status=open` (`wishlists.ts:19`) | R | → `{ items: WishlistQueueEntry[] }` | :69 | `wishlists:handle` | /pos KioskQueue (polling) |
| `wishlists.get` | GET `/api/wishlists/[code]` (:20) | R | → `{ wishlist, items }` | :76 | `wishlists:handle` | /pos WishlistModal, useOpenWishlist |
| `wishlists.claim` | POST `/api/wishlists/[code]/claim` (:21) | X | → `{ wishlistId }` | :89 | `wishlists:handle` | /pos "Open and bill" |
| `wishlists.dismiss` | POST `/api/wishlists/[code]/dismiss` (:22) | X | → void | :95 | `wishlists:handle` | /pos KioskQueueDrawer |

### New services the backend adds (no caller yet, see [gaps.md](gaps.md))
| Service | Endpoints | Phase | Gap |
|---|---|---|---|
| `auth` additions | `/api/auth/mfa/*`, `/api/auth/step-up`, `/api/me/sessions*` | B2 | G-01–G-04 |
| `users.resetMfa` | POST `/api/users/[id]/mfa/reset` | B2 | G-02 |
| `devices` | `/api/devices*`, `/api/devices/pair` | B6 | G-05, G-06 |
| `audit` | GET `/api/audit` | B7 | G-07 |
| `orders.void`, `orders.quote`, `bookings.editDates`, `customers.merge/remove` | see api-contract | B5, B4 | G-09 |
| health | GET `/api/health` | B0 | G-14 |

## 2. Transports outside `http.ts`
| Where | What | Backend note |
|---|---|---|
| `products.ts:56-74` | XHR multipart (upload progress) | Becomes an XHR POST of the signed Cloudinary form (D-238, D-378) |
| `customers.ts:35-48`, `bookings.ts:65-77` | `fetch` multipart | Same presign flow |
| `orders.invoiceUrl` | A link opened with `window.open` (`InvoicePreview.tsx:105`) | A cookie-authenticated GET that returns a PDF |
| `src/app/api/dev/wishlists*` (`src/lib/dev-wishlist-store.ts`) | Dev-only in-memory store shared by tablet and POS; no auth; turns itself off when `kiosk` and `wishlists` are live (`shared.ts:11`) | Reference for queue order and `contested`; deleted in B8 |
| `src/proxy.ts` | Reads `tbv_mock_session` (mock) or the Auth.js JWT (live, TODO) and `tbv_device`; redirects | Live: `getToken()`; a UX guard only |
| Server actions | none (`'use server'` not used) | — |
| Direct `fetch` in components | none | — |

## 3. Client state and server persistence
| Key / store | Storage | Holds | Server-side? |
|---|---|---|---|
| `tbv-pos-cart` v2 (`usePosCart`, `stores/usePosCart.ts:265-283`) | localStorage | lines, customer, discount, wishlist, salesStaff, **idempotencyKey**, **held[]**, recentCustomers, preferredMode, soundOn, completedOrderIds | Active cart and key: **no** (E11). Held carts: **no in v1** (D-242, G-20). Preferences: no |
| `tbv-kiosk-wishlist` v2 (`useKioskWishlist`) | sessionStorage | items, eventDate, name, phone, sent | **No**. Submitted once through `createWishlist` |
| `tbv:inventory-grid`, `tbv_admin_sidebar_collapsed`, `tbv-pos-paper-thermal` | localStorage | UI flags | No |
| `tbv_device` cookie | set by the mock `DemoPairButton` from JS | device identity | **Yes**: issued by `POST /api/devices/pair`, httpOnly (B7) |
| `tbv_mock_session` cookie, `tbv_mock_flags` | mock auth | — | Replaced by the Auth.js cookie (B1) |
| Dev wishlist store | dev-server memory | wishlists | **Yes**: the `wishlists` collection (B7) |

## 4. Shared types
- Request types are `z.infer` of the schemas in `src/validators/*`.
- Response types are in `src/services/types.ts`. Handlers import both, so the two sides can't drift.
- Money is integer minor units; percentages are basis points (`*Bp`), except `staffMaxDiscountPercent`. Days are `IsoDay` (`YYYY-MM-DD`); instants are ISO strings.

| Group | Types | Server notes |
|---|---|---|
| Common | `Paged<T>`, `PageQuery` | `pageSize` ≤ 100 |
| Users | `UserDTO`, `StaffDirectoryEntry`, `InviteLink` | Add `mfaEnrolled` to `UserDTO` (B2). The directory never carries email |
| Catalogue | `ProductDTO` (`version`, `costPrice?`), `ProductAvailability`, `AvailabilityWindow`, `ProductFacets`, `ProductBulkResult`, `CategoryDTO` | `costPrice` only with `products:read_cost`. Windows carry `customerName` (staff only) |
| Customers | `CustomerDTO`, `CustomerListItem`, `CustomerProfile`, `IdProofDTO`, `DuplicateSuggestion` | `IdProofDTO` never carries a URL or key |
| Orders and payments | `OrderSummary`, `OrderDTO`, `PaymentDTO`, `ReceiptDTO`, `CheckoutResult`, `OrderStatus`, `OrderKind` | Add `termsVersion` and `totals.taxRate` to `OrderDTO` (B5) |
| Bookings | `BookingSummary`, `BookingDTO`, `BookingLineDTO`, `BookingDetailResponse`, `BookingCounts`, `ReturnQuote`, `ReturnResult`, `ExtendQuote`, `AuditDTO` | Photo fields carry presigned URLs generated per response |
| Dashboard and reports | `DashboardDTO`, `RevenueReport`, `ItemsReport`, `BalancesReport`, `OverdueReport`, `StaffReport` | Money omitted without `dashboard:read_money` |
| Settings | `StoreSettings` (validators), `PublicSettings`, `PosSettings` | `exitPinSet` only |
| POS and wishlists | `AvailabilityCheckResult`, `AvailabilityLineResult`, `WishlistDTO`, `WishlistItem`, `WishlistQueueEntry` | `BOOKING_CONFLICT.details.lines` uses `AvailabilityLineResult` |
| Kiosk | `KioskProductDTO`, `KioskFacets`, `KioskSettings`, `KioskAvailability`, `WishlistCreated` | Public fields only |
| Auth | `Session`, `SessionUser`, `TokenInfo`, `AuthError`, `AuthErrorCode` (`src/lib/auth/types.ts`) | Add `mfaEnrolled` and the codes `MFA_REQUIRED`, `MFA_INVALID`, `MFA_ENROLLMENT_REQUIRED`, `STEP_UP_REQUIRED` (B1/B2) |

## 5. Cache prefixes writes invalidate (`invalidate(prefix)`, `src/hooks/useQuery.ts:52`)
| After | Prefixes |
|---|---|
| Booking action (`components/bookings/shared.tsx:25-26`) | `booking:{id}` (setQueryData), `bookings`, `booking-counts`, `calendar` (dead: the key is `bookings-range:`), `bookings-range`, `dashboard`, `recent-bookings`, `availability`, `customer:{cid}`, `customers`, `products` |
| Payment or refund (`ActionDialogs.tsx`) | `booking:{id}`, `bookings`, `dashboard`, `customer:{cid}`, `customers` |
| Customer save | `customer:{id}`, `customers`, `customer-duplicates:{id}`, `bookings`, `booking:` |
| Product save or bulk | `product:{id}`, `products:`, `products-facets`, `availability:{id}`, `categories` |
| Staff change | `users:` |
| Checkout (`CheckoutPanel.tsx`) | `pos:` (success or `PRODUCT_UNAVAILABLE`), `pos:availability:` (conflict) |
| Wishlist claim or dismiss | `wishlists:queue` |

Live mode shares data across terminals, so the gaps above matter more there (gaps.md §3).

## 6. Existing backend code audit (task 9)
| Item | State on 2026-11-17 | Action |
|---|---|---|
| `src/models/*` | **Missing** (Phase 1 never landed) | Write in B0 from [data-model.md](data-model.md) |
| `src/lib/constants.ts`, `dates.ts`, `availability.ts` | **Missing**; interim homes are `booking-status.ts`, `booking-constants.ts`, `day.ts`, `services/mock/availability.ts` | B0: move them, re-export from the old paths, so the mocks and server share one copy |
| Route handlers | Only `src/app/api/dev/wishlists*` (dev, no auth, `shared.ts` has the envelope and Zod `parse`) | B0 onward; delete the dev routes in B8 |
| Auth | `src/lib/auth/live.ts`: 9 stubs that reject. `mock.ts` is the reference (8 h session, 5/15 min lockout → 5 min, 3 resets/15 min, token checks purpose → used → expired). No next-auth installed | B1 |
| Proxy | `src/proxy.ts`: live `readSession()` TODO (`getToken`); matcher excludes `/api` | B1 |
| `server-only` | Not used anywhere | B0 adds it to `src/server/**` and `src/models/**` |
| Validators | `auth`, `user`, `common`, `booking`, `customer`, `product`, `category`, `settings`, `kiosk` (zod only, safe on the server); `password.ts` (no zod) | Reuse as the request schemas. New ones are listed in api-contract §3 (`loginWithMfaSchema`, `mfaCodeSchema`, `stepUpSchema`, `userListQuerySchema`, `productListQuerySchema`, `customerListQuerySchema`, `orderListQuerySchema`, `bookingListQuerySchema`, `bookingDatesSchema`, `uploadPresignSchema`, `idProofCompleteSchema`, `customerMergeSchema`, `voidSchema`, `deviceCreateSchema`, `devicePairSchema`, `reportQuerySchema`, `invoiceQuerySchema`, `orderEmailSchema`, `emailTestSchema`, `auditQuerySchema`) |
| Pure libraries to reuse on the server | `pricing.ts` (`priceCart`, `allocatePayments`, `staffDiscountLimit`, `taxOn`), `rental-fees.ts` (`settleReturn`, `lateFeeFor`, `extensionFeeFor`), `invoice.ts`, `money.ts` (`allocate`, `invoiceTotals`), `doc-numbers.ts` (`docNumber`), `day.ts` (`toStoreDay`), `booking-actions.ts` (`bookingActionState`), `availability-timeline.ts`, `reports.ts` (`resolveRange`, `comparePeriod`, `closerStats`), `report-csv.ts`, `lib/email/{templates,layout}.ts` (`renderEmail`), `services/mock/availability.ts` (`checkCart`, `effectiveWindow`, `freeByDay`, `overlaps`) | Import as-is; none touch the DOM or storage |
| Mock guards worth copying | `services/mock/db.ts:82-92` `currentActor()` (401), `requireAdmin()` (403 `{ required }`) | Logic moves into `apiRoute` |
| Dependencies | `package.json` has `next ^16.4.5`, `react ^19.3.1`, `zod ^4.6.7`; **no** next-auth, mongoose, `@node-rs/argon2`, resend, `@react-pdf/renderer`, `@aws-sdk/*`, sharp, otplib | Added in their phases, with exact versions for next-auth (pinned beta) |
| Env | No `.env.example`; code reads `NEXT_PUBLIC_API_MODE`, `NEXT_PUBLIC_API_LIVE`, `MAINTENANCE_MODE`, `DEV_ORIGINS`, `NEXT_PUBLIC_ENABLE_DESIGN_SYSTEM` | B0 adds the `.env.example` + Zod env schema (data-model §4) |
| Tests | `npm test` (node:test), `check:*` scripts, Playwright on mocks; `availability.test.ts` covers the overlap maths | Each phase adds handler tests for its security rules (auth, permission, validation, idempotency, rate limit) |
