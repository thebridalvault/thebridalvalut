# Progress Log (full archive)

> Frozen per-phase detail. The current-state summary is `docs/PROGRESS.md`; append each finished phase here.

## Phase 0: Analysis (2026-11-08) ✅

**Done**
- Wrote the core docs in `docs/01-analysis/`: `api-contract.md`, `booking-state-machine.md`, `schema-gaps.md`, `screen-inventory.md`, `open-questions.md`.
- Started `docs/DECISIONS.md` (D-01 to D-32, mostly *Proposed*). Added `CLAUDE.md` at the repo root.
- Slimmed the original 13-file pack on owner request. Permissions moved into api-contract §1, routes into screen-inventory §0, edge cases into booking-state-machine §7, UI rules into CLAUDE.md. The PRD, risks, summary, flows and design brief were dropped.

**Found**
- The repo has only an empty `index.ts` and `skills-lock.json`. **Missing:** `src/models/*`, `src/validators/*`, `src/lib/{constants,dates,availability,motion}.ts`, `src/styles/tokens.css`, `src/components/ui/Button.tsx`, `docs/design/colour-system.md`, `docs/design/motion-system.md`.
- So the schema audit is spec-only ("Unverified"), and token and preset names are unknown.

**Before Phase 2**
1. Add the Phase 1 code and the design files. Run the checklist in `schema-gaps.md` §6 and update its verdicts.
2. Owner confirms the *Proposed* decisions in `DECISIONS.md` and answers what they can in `open-questions.md`.
3. Provision a MongoDB **replica set** (transactions). Set the `SETUP_TOKEN` env var.

## Phase 2a: Visual foundation and shells (2026-11-08) ✅

**Done**
- Owner supplied `src/lib/motion.ts`, `src/styles/tokens.css`, `tailwind.config.ts`, `src/components/MotionProvider.tsx`, `src/components/ui/Button.tsx`. Saved verbatim, then extended additively (D-37 `drawerLeft`, D-39 `Button.forceState`, D-40 config extensions).
- Next.js 16 app scaffolded (D-44): `package.json`, `tsconfig.json` (strict, `@/*`), PostCSS, ESLint flat config with two project rules: no `@/models` imports in client code, no raw hex literals in components/app.
- Tokens: `src/styles/foundation.css` (type scale, density, layout, z-index, pattern size). Density via `data-density="compact|comfortable"` and `data-surface="pos"` → `--control-h`, `--target-min` (44/48/56), `--row-h`. Calendar patterns `.pattern-booked` / `.pattern-cleaning`. Fonts: Cormorant Garamond + Inter (D-41).
- 26 components in `src/components/ui` (below), 4 shells in `src/components/shells`, route groups `(auth)`, `(admin)`, `(pos)`, `(kiosk)`, root redirect to `/login`, `not-found`, app icon.
- `/dev/design-system` (D-42): every component in each applicable state, density switch, reduced-motion simulation, Motion section (every Button variant × size in rest / forced hover / loading / success, replay for modal, drawer, toast, stagger, heartPop), react-hook-form + zod demo.
- `scripts/check-contrast.ts` + `npm run check:contrast` + `.github/workflows/ci.yml` (typecheck → lint → contrast → build) (D-49).
- `docs/design/colour-system.md` landed (owner). Components and shells reconciled with it: status pill icons and cues, solid booked days, ink-raised sidebar and toasts, white admin/POS pages, no cherry in POS chrome, black kiosk attract screen, white auth card (D-36, D-50 to D-54).
- Lib helpers: `src/lib/cn.ts`, `money.ts` (`formatMoney`), `day.ts` (whole-UTC-day maths), `booking-status.ts` (D-36). Hook: `src/hooks/useOnline.ts`.

**Verified**
- `tsc --noEmit` clean, `eslint .` clean, `next build` succeeds.
- Chrome (puppeteer) on every route plus scripted interactions (modal, drawer, confirm, toasts, table states, date picker, form validation, scanner): **0 console errors or warnings**.
- Lighthouse accessibility: **100** on `/dev/design-system`, `/admin`, `/pos`, `/kiosk`, `/login` (dev server). Best practices 100.
- Contrast: `npm run check:contrast` on colour-system.md: **39 declared pairs, 0 failing**, 1 overstated claim (D-55). Lowest: placeholder 4.54:1, chart amber 4.51:1, control edge 3.45:1. A wider fixture of the 52 pairs the components use also passes. See D-43 for the cherry-on-black note.

### Component reference (`src/components/ui`)
| Component | Key props | Notes |
|---|---|---|
| `Button` (owner) | `variant` primary\|dark\|outline\|ghost\|subtle, `size` sm\|md\|lg\|xl, `loading`, `loadingText`, `success`, `successText`, `leftIcon`, `rightIcon`, `fullWidth`, `disabledReason`, `forceState` (preview only) | Never fork; extend via variants |
| `IconButton` | `label` (required, aria-label + tooltip), `icon`, `variant` ghost\|outline\|dark\|primary\|subtle, `size` sm\|md\|lg\|xl, `pressed`, `disabledReason`, `tone` light\|dark | sm has a 44 px hit area |
| `FormField` | `label`, `hint`, `error`, `required`, `hideLabel`, `id` | Provides id / aria-describedby / aria-invalid to the control inside via `useFormField` |
| `Input` | native input props + `leftIcon`, `rightSlot`, `invalid` | `h-control` (density-aware) |
| `Textarea` | native props + `invalid` | |
| `Select` | `options[] {value,label,disabled}`, `placeholder`, `invalid` + native props | Native select |
| `Combobox` | `options[] {value,label,description,disabled}`, `value`, `onValueChange`, `onInputChange` (server filter), `loading`, `emptyText`, `placeholder`, `invalid` | ARIA 1.2 combobox |
| `Checkbox` | `label`, `description`, `indeterminate`, `error`, `invalid` + native props | Works with RHF `register` |
| `Switch` | `checked`, `onCheckedChange`, `label`, `description`, `onText`/`offText`, `disabled` | role=switch, visible On/Off text |
| `RadioGroup` | `legend`, `options[]`, `value`, `onValueChange`, `orientation`, `error`, `hideLegend`, `disabled` | fieldset + native radios |
| `DateRangePicker` | `value {start,end}`, `onChange`, `today` (required), `unavailable {day: booked\|cleaning}`, `bufferDays`, `isDisabled`, `minDate`, `maxDate`, `months` 1\|2, `label`, `locale`, `hideLegend` | D-46. Also exports `CalendarLegend` |
| `Modal` | `open`, `onOpenChange`, `title`, `description`, `footer`, `size` sm\|md\|lg, `dismissible`, `hideClose`, `onOpenAutoFocus` | Radix Dialog; exports `Scrim` |
| `Drawer` | `open`, `onOpenChange`, `title`, `description`, `footer`, `side` right\|left, `hideTitle` | |
| `ConfirmDialog` | `open`, `onOpenChange`, `title`, `description`, `confirmLabel`, `cancelLabel`, `onConfirm` (sync or async), `destructive`, `loading` | Destructive = `dark` + trash icon, focus on Cancel; stays open if `onConfirm` rejects |
| `Toast` | `<ToastProvider>` (in root layout); `useToast().toast({title, description, tone, duration, action})`, `dismiss(id)` | D-45 |
| `Tabs` | `items[] {value,label,count,disabled,content}`, `value`, `onValueChange`, `label`, `size` md\|lg | layoutId underline; `tabIds()` for custom panels |
| `Badge` | `tone` neutral\|primary\|dark\|success\|warning\|danger\|info, `icon`, `size` sm\|md | |
| `StatusPill` | `status` (BookingStatus), `size` sm\|md | Icon + label per colour-system.md (draft dashed, cancelled struck through, returned = "In cleaning"), crossfade on change |
| `Card` / `CardHeader` | `interactive`, `tone` default\|muted\|dark, `padding` none\|sm\|md\|lg / `eyebrow`, `title`, `actions` | Interactive = cardHover preset; one link inside |
| `Skeleton` | `shape` text\|rect\|circle, `lines`, `className` | Pulse stops under reduced motion (incl. simulated) |
| `EmptyState` | `title`, `description`, `icon`, `action`, `tone` default\|error, `size` compact\|comfortable | Error tone = role=alert |
| `DataTable<T>` | `caption`, `columns[] {id, header, cell, sortValue, filterValue, align, className}`, `rows`, `getRowId`, `loading`, `error {message,onRetry}`, `empty`, `searchable`, `pageSize`, `initialSort`, `onRowClick`, `rowLabel`, `toolbar`, `manual {total,page,onPageChange,sort,onSortChange,search,onSearchChange}` | Client mode or server `Paged<T>` mode |
| `Money` | `amount` (int minor units), `currency`, `minorDigits`, `locale` | Values come from StoreSettings; tabular |
| `Stepper` | `value`, `onValueChange`, `label`, `min`, `max`, `step`, `size` md\|lg\|xl, `disabled`, `hideLabel` | D-35, spinbutton |
| `ImageGallery` | `images[] {src, alt}`, `label`, `aspect` portrait\|square, `size` compact\|kiosk | Swipe, arrows, thumbnails, empty state |
| `BarcodeInput` | `onScan(code)`, `status {tone, message}`, `loading`, `keepFocus`, `label`, `size` + input props | Enter-terminated; `keepFocus` refocuses after dialogs close and catches stray scanner keystrokes; `data-scan-input` |

### Layout walkthrough (screenshots in `docs/screenshots/phase-2/`)
- **Auth** (`/login`, `auth-desktop.png`, `auth-mobile.png`): two columns on desktop. Left is an ink brand panel with the wordmark, a thin cherry-on-dark rule, an italic serif line and a "Staff & admin" eyebrow. Right is a white card (`max-w-modal-sm`) on `surface-muted`. On mobile the panel drops away and the wordmark sits above the card.
- **Admin** (`/admin`, `admin-desktop.png`, `admin-mobile.png`): fixed `ink-raised` sidebar (`w-sidebar`) with grouped nav (Overview / Inventory / Store). The active item has an `ink-hover` fill, bold text and a cherry-on-dark bar animated with `layoutId`. "Open POS" sits at the bottom (D-26). Sticky white top bar shows the section title and an actions slot. White page, `max-w-content`. Below `lg` the sidebar becomes a hamburger + left Drawer. Offline banner under the top bar. `pageTransition` on navigation.
- **POS** (`/pos`, `pos.png`): full-height, no sidebar, white page. Black 64 px bar with wordmark and big 48 px nav tabs (Register, Orders, Bookings, Calendar, Customers) with a white underline (cherry is kept for Checkout only). Content scrolls inside; a fixed footer lists F2 / F4 / Esc as `<kbd>`. `data-surface="pos"` makes every control 48 px. No page transition (motion never delays input). Offline banner says checkout and booking actions are disabled.
- **Kiosk** (`/kiosk`, `kiosk-tablet.png`): the attract screen is full-bleed black with a white serif wordmark and headline, a `cherry-on-dark` rule and italic accent, and calm grey supporting text. The frame is `data-density="comfortable"` (56 px targets), `min-h-dvh` + safe-area padding (works with or without browser chrome), `touch-manipulation`, no text selection, no hover-only affordances. Browsing screens (Phase 8) go in `(browse)`, which adds the white surface and a wordmark header with an actions slot for the wishlist counter (D-53).
- **Design system** (`/dev/design-system`, `ds-*.png`): status pills, dark toasts, date picker with booked / cleaning / buffer, confirm dialog with focus on Cancel.

**Left / next phase must know**
- **`docs/design/motion-system.md` is still missing.** The motion presets in `src/lib/motion.ts` are used as supplied; re-check usage against the doc when it lands. colour-system.md is in and CI's contrast step passes.
- Phase 1 code (`src/models`, `src/validators`, `src/lib/{constants,dates,availability}.ts`) is still missing. When it lands: point `booking-status.ts` at `constants.ts`, feed `DateRangePicker.today` from `toStoreDay()`, and run schema-gaps.md §6.
- The rest of Phase 2 is not started: NextAuth + middleware (screen-inventory §0), User model, `/setup`, invites, typed API client + mocks (D-29), real Login/Setup/Invite/Forbidden screens. Shells take an optional `user` prop for when the session exists.
- `OfflineBanner` uses `navigator.onLine` only; add `GET /api/health` polling when the endpoint exists.
- Product images use plain `<img>`; switch to `next/image` once image hosting is chosen (Phase 3).
- Owner approval needed on D-33 to D-55 (all Proposed except D-43). D-36 asks where `draft` bookings come from.

## Phase 2b: Authentication screens on mock auth (2026-11-08) ✅

**Done**
- All auth screens inside `(auth)`, built from Phase 2 components and wired to `auth` from `@/lib/auth` (mock by default, `NEXT_PUBLIC_API_MODE=live` switches to `src/lib/auth/live.ts`).
- Zod schemas: `src/validators/auth.ts` (`loginSchema`, `setupSchema`, `acceptInviteSchema`, `forgotPasswordSchema`, `resetPasswordSchema`) and the password policy `src/validators/password.ts` (rules, blocklist, strength). Shared by forms and the future API.
- Mock auth `src/lib/auth/mock.ts` + contract `src/lib/auth/types.ts`, route guard `src/proxy.ts` (Next 16's `middleware.ts`, D-62), `SessionProvider` / `useSession`, `<RoleGate roles={[...]}>`, `SessionExpiredModal`, `UserMenu` with sign-out confirmation, dev **Dev states** drawer.
- New UI: `Alert` (inline icon + text, focusable, role=alert for error/warning), `PasswordInput` (show/hide), `PasswordStrength` (animated meter + inline rules), `AuthCard`, `TokenStatus`. `ConfirmDialog` gained `confirmVariant` / `confirmIcon`; Admin and POS shells now show the signed-in user, sign-out and the session-expired modal; POS shows an Admin link via `RoleGate`.
- **Sign-up policy:** the analysis decided **no public sign-up** (D-02, api-contract §1), so `/signup` is an informational page explaining invitation-only access (D-58).
- **Forgot password:** the brief asked for self-service reset, which overrides the earlier Proposed default "admin-initiated only" (D-22 → superseded by D-56). Confirm or revert.
- Docs: api-contract (routes, `INVITE_USED`, `POST /api/password-reset`, schema names), screen-inventory (A-03 to A-06, S-01 → `/unauthorized`, proxy), open-questions OQ-08, DECISIONS D-56 to D-69.

### Screens and states (all reachable from the Dev states drawer)
| Screen | Route | States | How to reach in dev |
|---|---|---|---|
| Login | `/login` | default · validation (focus first field) · generic error (shake, focused alert) · locked with countdown · no connection · submitting · success tick → redirect · banners: session ended, signed out, password updated | `?state=error\|locked\|network\|loading\|success`, `?reason=session-expired\|signed-out\|password-reset`, `?mock=slow`; real lockout = 5 wrong tries |
| Setup | `/setup` | checking · form with strength meter · wrong setup code (field error) · submitting · success → `/admin` · already set up · unreachable | `?mock=needs-setup`, `&state=token-invalid\|loading`, `?mock=network-error`, `?mock=slow,needs-setup` |
| Accept invite | `/accept-invite/[token]` | checking · valid (email read-only, name, password, strength) · expired · already used · invalid · unreachable · submitting · success → role home | tokens `invite-valid`, `invite-expired`, `invite-used`, anything else; `?mock=slow\|network-error` |
| How to get access | `/signup` | informational | — |
| Forgot password | `/forgot-password` | form · submitting · sent (same text whether or not the account exists) · send again · rate limited (countdown) · network error | `?state=sent\|locked\|loading`, `?mock=network-error`; the dev "email" link appears on the sent screen |
| Reset password | `/reset-password/[token]` | checking · valid · expired · already used · invalid · unreachable · submitting · updated → sign in (email prefilled) | tokens `reset-valid`, `reset-expired`, `reset-used`, anything else; `?state=success` |
| Unauthorized (403) | `/unauthorized` | signed in as the wrong role: explains, "Go to the POS/dashboard", "Sign in as someone else" | sign in as staff, open `/admin/settings` |
| Session expired | modal in Admin/POS | blocking modal → `/login?next=…&reason=session-expired` | Dev states → "Expire session now", or `/admin?state=session-expired` |
| Logout confirmation | modal in Admin/POS | confirm (dark button) → `/login?reason=signed-out` | sign-out icon in the top bar, or `/admin?state=logout` |

Seed accounts (mock): `owner@bridalvault.test` (Admin), `staff@bridalvault.test` (Staff), `former@bridalvault.test` (deactivated → generic error); password `Ivory-Lace-2026`; setup code `tbv-dev-setup-code-2026`. In dev, the login card has a "Dev only · demo accounts" box: **Admin** / **Staff** fill the seed email and password and focus Sign in (hidden in production and in live auth mode).

### Mock auth functions the backend must replace
Contract: `AuthClient` in `src/lib/auth/types.ts`. Replace each stub in `src/lib/auth/live.ts`; screens don't change.

| Function | Mock behaviour (`mock.ts`) | Real implementation |
|---|---|---|
| `getSession()` | Reads the `tbv_mock_session` cookie | NextAuth `getSession()` (client) / `auth()` (server); session callback re-checks user `status` (api-contract §1) |
| `signIn(input)` | Seed users, generic `INVALID_CREDENTIALS`, lockout per email (D-61) | `signIn('credentials', { ...input, redirect: false })`; map `CredentialsSignin` → `INVALID_CREDENTIALS`, custom code → `RATE_LIMITED` + `retryAfterSec`; then `getSession()` |
| `signOut()` | Clears the cookie | `signOut({ redirect: false })` |
| `getSetupStatus()` | `?mock=needs-setup` | `GET /api/setup/status` |
| `setup(input)` | Checks `MOCK_SETUP_TOKEN`, creates admin, signs in | `POST /api/setup` (checks `SETUP_TOKEN`, creates User + StoreSettings.storeName, audits), then `signIn` |
| `getToken(token, purpose)` | Seeded tokens; `INVITE_INVALID/USED/EXPIRED` | `GET /api/invites/[token]` (hashed lookup, purpose must match) |
| `acceptInvite(token, input)` | Activates user, marks token used, signs in | `POST /api/invites/[token]/accept`, then `signIn` |
| `requestReset(input)` | Generic success, 3 per 15 min, stores the "email" link | `POST /api/password-reset` (always 202; emails via Resend/Nodemailer if active) |
| `resetPassword(token, input)` | Sets password, marks token used, clears lockout | `POST /api/invites/[token]/accept` with a reset token |
| `proxy.ts` → `readSession` | Decodes the mock cookie | `getToken({ req })` from NextAuth (JWT `role` claim) |
| `mockControls`, `DevStateSwitcher` | Dev only | Delete or keep for mock mode; never rendered in production |

**Verified**
- `tsc`, `eslint` (including React Compiler rules) and `next build` clean.
- Chrome end-to-end, 33 checks all passing: Enter submits; focus moves to the first invalid field (error linked by aria-describedby); generic error focused and role=alert; show/hide; 5 failures lock with countdown and disabled submit; `next` honoured only when allowed (staff with `next=/admin/settings` → `/pos`); staff → `/unauthorized`; RoleGate hides and shows the Admin link; sign-out confirmation → banner; admin → `/admin`; real cookie expiry → blocking modal → login with `next` + reason; setup wrong code → focused field error, then success → `/admin`; invite expired/used/invalid and accept → `/pos`; forgot → reset via the mock "email" → sign in with the new password; reset expired/used/invalid; phone has no horizontal scroll. **0 console errors or warnings.**
- Proxy via curl: signed out → login with `next`; staff on `/admin` → `/unauthorized`; signed in on `/login` → role home; expired cookie → `reason=session-expired`; `/kiosk` without a device → `/kiosk/pair`.
- Lighthouse on 10 auth screens/states: accessibility **100**, best practices **100**.
- Production (`next start`): `?state=` ignored, no Dev states button, `/dev/design-system` 404.
- Screenshots: `docs/screenshots/phase-2b/` (desktop, phone, tablet).

**Left / next phase must know**
- NextAuth isn't installed. Wiring it = implement `live.ts` + the proxy `getToken` TODO + the endpoints in api-contract §3.1, plus the User model (schema-gaps G1, G11) and `SETUP_TOKEN`.
- The mock keeps users and tokens in browser memory: a full reload resets them (the session cookie survives). Client-side navigation keeps them, which is enough for every flow.
- Owner to confirm D-56 (self-service reset) and the other Proposed decisions D-57 to D-69.

## Phase 4a: Admin experience on mock services (2026-11-09) ✅

**Done**
- **Typed service layer** `src/services/` (D-70): one file per resource with its interface (signatures from api-contract.md) and the live `fetch` client (`http.ts`), plus mock implementations in `src/services/mock/`. Screens import `api` from `@/services`. Errors are thrown as `ApiError` (D-71). `?scenario=slow,error,offline,empty,conflict` drives every state (D-72).
- **Mock data** (`src/services/mock/fixtures.ts`): a Mumbai boutique in INR (paise), Asia/Kolkata, en-IN. 25 products, 32 customers, 12 staff, 47 bookings, about 160 orders and 220 payments over 90 days, all dated relative to the store-local today and seeded deterministically. The seed checks itself against the overlap rule and warns on any double-booking (none). Edge cases: 2 overdue returns (one colliding with tomorrow's pickup), the Polki Choker Set booked out for the next 33 days, an out-of-service and an archived product, 11 unpaid balances, a 1-day rental, 2 deactivated users, a pending, an expired and a cancelled invite, and an empty category (Menswear).
- **Shell** (`AdminShell`): the seven nav items from the brief (D-73) with `RoleGate` on admin-only items. The sidebar collapses to an icon rail, persisted per browser (D-75), with the toggle in the top bar. Top bar: global search over products, customers and invoices (`/` or Ctrl/⌘+K, ARIA combobox, D-76), a notifications placeholder, and a user dropdown menu. `RequireRole` behind the proxy (D-90). `StoreProvider` supplies currency, locale and timezone from settings.
- **Dashboard** `/admin` (AD-01): 6 KPI cards linking to filtered lists, today's and tomorrow's pickups and returns with Call and Details quick actions (D-84), Needs attention (collisions, overdue, unpaid, booked out; D-89), revenue over time (recharts, D-86, D-78), recent bookings, a read-only booking drawer, 60 s auto-refresh, and a stale-data banner when a refresh fails or the browser is offline.
- **Staff** `/admin/staff` (AD-06): paged list with status and role filters; invite modal that returns a copyable one-time link (D-79); change role; deactivate and reactivate; resend invite; cancel invite (D-82); send a password reset link. Admins can't change their own role or deactivate themselves: the menu items are disabled with the reason, and a note under the table explains it (D-81).
- **Settings** `/admin/settings?tab=` (AD-08): Store profile, Rental rules (buffer with a live example, deposit policy, late fee with grace days and a worked example, pickup rule), Tax and currency (currency lock, inclusive/exclusive/none, rates with a default, payment methods), Invoice (prefix, next number that only moves up, yearly reset, preview, versioned terms), Categories (add, rename, delete blocked while in use), Email templates (sender + links to `/admin/settings/emails/[key]` Phase 9 placeholders, D-85). Guards: a discard-changes dialog on tab switch, `beforeunload` while dirty, a stale-version banner, and save disabled offline.
- **Also built**: Inventory `/admin/products` (AD-02, read-only), Bookings `/admin/bookings` (AD-11) and Customers `/admin/customers` (AD-12, D-74), and Reports `/admin/reports` (the revenue report; CSV and other reports in Phase 9).
- **New components**: `ui/Menu` (portalled APG menu button), `ui/DecimalInput` (`MoneyInput`, `PercentInput`: integer minor units and basis points, no float drift), `ui/Pager` (shared with DataTable), `ui/SegmentedControl`; `admin/*` (PageHeader, KpiCard, FilterBar, RevenueChart, RevenueCard, GlobalSearch, BookingDrawer, OrderDrawer, NotificationsButton, CopyLink); hooks `useQuery`, `usePagedList`, `useDebouncedValue`, `useStoredFlag`, `useStoreToday`, `useNow`. Validators: `common.ts`, `user.ts`, `category.ts`, `settings.ts`.
- **Docs**: DECISIONS D-70 to D-90; api-contract (users, categories, `q` on orders and bookings, dashboard DTO, revenue report, settings errors, DTO additions, §6 location); screen-inventory (AD-11 to AD-13, updated AD-01/06/08/09); CLAUDE.md client rule. Mock auth users renamed and given ObjectIds (D-87).

**Verified**
- `tsc`, `eslint` (React Compiler rules), `check:contrast` (39 pairs, 0 failing) and `next build` all clean.
- Chrome (puppeteer, against the dev server) on every sidebar route plus the email preview: **0 console errors or warnings**. No horizontal scroll at 390 px on any admin route.
- 26 scripted interaction checks passed:
  - Staff: own role and deactivate items disabled with their reasons; menu focus management and Esc; deactivate wording with focus on Cancel; duplicate email shows a field error and focuses the field; the invite link is produced; resending an expired invite makes it pending.
  - Search: `/` opens it; product results open the filtered list; an invoice opens the order drawer.
  - Dashboard: the booking drawer shows "3 days overdue".
  - Settings: the buffer example updates live; the discard dialog appears on tab switch; the save toast appears; the invoice number can't go down; the `beforeunload` guard fires; the stale-version banner appears (`?scenario=conflict`); delete is disabled for in-use categories.
  - Shell and access: the collapsed sidebar persists; the dashboard error state shows; staff are sent to `/unauthorized` from `/admin/staff`.
  - One more check read page 1 after deactivating and failed, but by design: deactivated people sort last, so Priya moves to page 2. The deactivation itself succeeded.
- Screenshots: `docs/screenshots/phase-4a/`.
- **Not run this phase:** Lighthouse.

### Service functions the backend must replace
Each mock lives in `src/services/mock/<resource>.ts`. The live client in `src/services/<resource>.ts` is already written, so implementing the route handler is enough and screens don't change. Contract tests should run the same validators against both.

| Service function | Endpoint | Mock behaviour to reproduce | Notes for the real handler |
|---|---|---|---|
| `api.users.list({ status, role, page, pageSize })` | `GET /api/users` | Admin only; sorted active → invited → deactivated, then name | `UserDTO.invite` = live token's `{ purpose, expiresAt }` only |
| `api.users.create(InviteUserInput)` | `POST /api/users` | `DUPLICATE_EMAIL`; creates `invited` user + 72 h token; returns `{ user, invite: { url, expiresAt } }` | Hash the token (D-03), send the email, audit `user.invite` |
| `api.users.update(id, UpdateUserInput)` | `PATCH /api/users/[id]` | `SELF_CHANGE_NOT_ALLOWED`, `LAST_ADMIN`, `INVALID_TRANSITION` (activate an invited user); deactivation drops the token | Session callback must re-check status (api-contract §1); audit role/status |
| `api.users.sendInvite(id, { purpose })` | `POST /api/users/[id]/invite` | Invite only for `invited`, reset only for `active`; rotates the token; returns `{ url, expiresAt }` (reset = 1 h) | Wire the tokens into `lib/auth/live.ts` `getToken`/`acceptInvite`/`resetPassword` |
| `api.users.revokeInvite(id)` | `DELETE /api/users/[id]/invite` | Clears the token; user stays `invited` | — |
| `api.settings.get()` / `update(input)` / `getPublic()` | `GET`/`PATCH /api/settings`, `GET /api/settings/public` | `STALE_VERSION` (details `current`), `CURRENCY_LOCKED`, `INVOICE_NUMBER_TOO_LOW`; bumps `version`; bumps `terms.version` when the text changes | `currencyLocked` = any order exists; `invoiceMinNextNumber` from the Counter (`invoice:YYYY`); audit `settings` with before/after |
| `api.categories.list/create/update/remove` | `/api/categories` | `DUPLICATE_CATEGORY` (case-insensitive), `CATEGORY_IN_USE { productCount }` | New Category model; Product.category becomes an id (D-80) |
| `api.products.list({ q, category, mode, status, page })` | `GET /api/products` | q on name/barcode; cost price only for Admin | Phase 3 |
| `api.customers.list({ q, page })` | `GET /api/customers` | q on name, phone (digits match), email | Phase 5 |
| `api.bookings.list(query)` / `get(id)` | `GET /api/bookings`, `/api/bookings/[id]` | `due` buckets, `q`, newest first; `BookingSummary` D-88 fields | Phase 7; `returns`/`audit` are empty in the mock |
| `api.orders.list(query)` / `get(id)` | `GET /api/orders`, `/api/orders/[id]` | `q` on invoice/customer; summary has `bookingCount` | Phase 5 |
| `api.dashboard.get()` | `GET /api/dashboard` | `src/services/mock/dashboard.ts` `computeDashboard` is the reference for every KPI and alert (D-77, D-89); money omitted for Staff | Aggregate in Mongo; reuse `lib/availability.ts` for "booked out" and collisions |
| `api.reports.revenue({ from, to })` | `GET /api/reports/revenue` | Store-local days; sale/rental/fee payments in, refunds out, deposits excluded | Phase 9 adds CSV |

**Left / next phase must know**
- `src/services/mock/availability.ts` and `toStoreDay` in `src/lib/day.ts` are **interim copies** of Phase 1 code that is still missing (`lib/availability.ts`, `lib/dates.ts`). Point the mocks at those files when they land, and run schema-gaps §6.
- The mock DB lives in the tab: a full reload re-seeds it, and edits survive client-side navigation only. The mock auth and service stores are separate, so deactivating someone on /admin/staff doesn't stop them signing in with mock auth.
- Booking actions in the drawer (Start pickup, Process return) are disabled until P-08/P-09 (Phase 7). Inventory "Add product" is disabled until Phase 3. Report CSV is disabled until Phase 9.
- `UserMenu asMenu` is admin-only; the POS keeps the compact sign-out button.
- `Card`'s header now wraps (`flex-wrap`), and DataTable pagination is the shared `Pager`. Neither change alters existing screens visually.
- Owner to confirm D-70 to D-90. The ones that change data or behaviour: D-78 (revenue definition), D-80 (categories as ids), D-81 (no self-change), D-83 (currency lock, invoice numbers only move up, `taxId` field), D-89 (alert rules).

## Phase 4b: Performance pass (2026-11-09) ✅

**Done**
- **Data cache** (D-91): `useQuery` now runs on SWR, configured in `DataProvider` (dedupe, stale-while-revalidate, keep previous data, focus refresh, retry policy, cache cleared on user change). `usePagedList` exposes `tableState`, so DataTable keeps old rows dimmed while paging and filtering instead of flashing a skeleton. `invalidate(prefix)` refreshes every cached page after a staff change.
- **No request waterfalls**: revenue takes `?days=N` (D-93); the chart and the opening Settings tab download their code in parallel with their data.
- **Prefetch on intent** (D-95): sidebar hover, focus or touch warms the page's first query (same keys) and its lazy code.
- **Lazy loading** (D-92, D-94): mock services and mock auth load on first call (zod and fixtures out of page bundles; nothing in live mode). recharts, the booking and order drawers, the invite modal and each Settings tab are split with `lazyComponent`. `next/dynamic` was tried and replaced, because React 19 holds Suspense fallbacks for at least ~300 ms. Gallery thumbnails use `loading="lazy"`.
- **Route loading UI** (D-96): `loading.tsx` with a layout-matched skeleton for every admin route, the email preview, POS, kiosk and auth.
- **React Compiler** enabled (D-98). Mock latency 80–180 ms (D-97).
- New files: `src/components/DataProvider.tsx`, `src/components/lazy.tsx`, `src/components/admin/{prefetch.ts,LazyRevenueChart.tsx,LazyBookingDrawer.tsx,PageSkeletons.tsx}`, `src/components/dev/DevTools.tsx`, `src/services/lazy.ts`, the `loading.tsx` files. Packages: `swr` 2.5.1, `babel-plugin-react-compiler` 1.0.0 (dev).

**Measured** (production build, `next start`, headless Chrome on the same machine, mock mode)

| Route (cold load) | Data on screen, before | After |
|---|---|---|
| `/admin` dashboard (key figures / everything incl. chart) | 1031 ms (all) | 481 / 486 ms |
| `/admin/products` | 650 ms | 236 ms |
| `/admin/bookings` | 598 ms | 267 ms |
| `/admin/customers` | 610 ms | 288 ms |
| `/admin/reports` | 830 ms | 311 ms |
| `/admin/staff` | 492 ms | 261 ms |
| `/admin/settings` | 502 ms | 239 ms |

| Client navigation (sidebar click → data on screen) | Before | After (3 runs) |
|---|---|---|
| First visit (Bookings, Staff, Settings) | 453–633 ms | 68–103 ms (one 388 ms outlier) |
| Revisit (Dashboard, Bookings) | 604–929 ms | 70–97 ms |

- JavaScript: the dashboard's critical path no longer waits for recharts (105 KB gz, now fetched in parallel). Staff page transfer is down from about 430 KB to 355 KB in mock mode. In live mode the mock chunks (zod and fixtures, about 55 KB gz) don't load at all.
- Regressions: `tsc`, `eslint`, `next build` clean. All **29** interaction checks pass on the production build, with **0 console errors**. The dev server works with the compiler on. `?scenario=slow` still shows every skeleton.

**Left / next phase must know**
- Not measured: Lighthouse, a throttled network, live mode (no API yet). Absolute numbers include the mock's 80–180 ms latency; real-API numbers will differ.
- Not directly tested: the cache clearing when the signed-in user changes (CacheGuard). Test it when NextAuth lands.
- Not done, owner's call: framer-motion `LazyMotion` (~25 KB gz) would mean switching every `motion.*` to `m.*`, including the owner's `Button.tsx`. Mock auth still loads with the auth screens that import it directly (dev helpers on Login and Forgot password).
- New screens: follow the Performance rules in CLAUDE.md (`useQuery`, `lazyComponent`, `loading.tsx`, prefetch entry).

## Phase 3: Admin inventory (2026-11-09) ✅

**Done**
- **Routes** (D-111): `/admin/inventory` (AD-02), `/admin/inventory/new` (AD-03), `/admin/inventory/[id]?tab=overview|availability|history|barcode` and `/[id]/edit` (AD-04), `/admin/inventory/labels?ids=` (AD-05). `/admin/products` redirects there with its query (next.config). Each route has a layout-matched `loading.tsx`; the sidebar prefetch covers the list.
- **List** (AD-02): table and photo-grid views (remembered per browser), search on name, SKU or barcode, filters for category, rent or sale, status, size, colour and **available between** two dates (a modal date picker; the server keeps only active rentable items free for `[from, to + buffer]`). Filters live in the URL. Selection survives paging and filtering; bulk **Activate**, **Deactivate** (a second confirmation lists products with upcoming bookings, E19), **Change category**, **Print labels**. Each row has a menu (view, edit, print label, activate or deactivate).
- **Form** (AD-03, AD-04 edit): sections Basics, Images, Pricing and deposit, Rental rules, Stock, Barcode, with a sticky section nav that counts errors per section and a sticky save bar. `productCreateSchema` via zodResolver; every error shows at once, focus moves to the first field. Prices are typed in major units and each hint shows the saved minor units (D-114). Buffer: store default or set for the product, with a live "5-day rental blocks N days" example. Barcode: same as the SKU or an existing tag (a scanner's Enter checks the code, D-116), live CODE128 preview. Server errors land on their field: `DUPLICATE_SKU`, `DUPLICATE_BARCODE`, `STOCK_BELOW_BOOKED`, `VALIDATION_FAILED` issues. Edits are pinned to the version they opened with; `STALE_VERSION` shows a banner and keeps the edits (D-115). Unsaved-changes guard on reload, tab close and in-app links (D-109).
- **Images**: multi-file picker and drop zone, client-side type and size checks, per-file progress with cancel and retry, drag to reorder (handle) and keyboard reorder (arrow keys on the handle, or move buttons; focus follows, moves are announced), Make primary, required alt text (D-102, D-103). All product photos now go through `next/image` with `sizes` inside a fixed 3:4 box.
- **Detail** (AD-04): Overview (gallery, facts with store-default fallbacks, a "right now" card: free or booked today, next booking, free again), **Availability** timeline (D-113: a row per month for 7 months, free / partly booked / booked / cleaning days, booking bars split into rental and cleaning; select a bar to open the booking drawer), History (current and past bookings, paged, rows open the drawer), Barcode (preview, download SVG, print labels). Activate and Deactivate in the header.
- **Labels** (AD-05, D-112): A4 sheet of 24 (70 × 37 mm) or a 50 × 25 mm roll; name, SKU, price (toggle) and barcode; copies per product, skip used labels on a part-used sheet, add products by search, a sheet preview with zoom, browser print at true size (`@page` + mm units; only the sheets print).
- **Service layer**: `api.products` gained `get`, `create`, `update`, `bulk`, `byBarcode`, `facets`, `availability` and `uploadImage` (live upload via XMLHttpRequest for progress); `api.bookings.list` takes `period`. The mocks implement every rule above. Seed products have SKUs, descriptions and generated photos (D-118); `?scenario=bulk` adds 1,200 products (D-106).
- **Shared pieces**: `ButtonLink` in `Button.tsx` (D-110), `Checkbox compact` (D-117), `ProductImage`, `Breadcrumbs`, `UnsavedChangesGuard`, `setQueryData` in `useQuery`, `src/lib/availability-timeline.ts`, `src/lib/labels.ts`, `src/components/inventory/*`. `Modal` and `Drawer` titles now sit in a `div` instead of `<header>` (axe: a second banner landmark). Package: `react-barcode` 1.6.1.
- **Docs**: DECISIONS D-99 to D-118; api-contract §2 (3 codes), §3.4, §3.7, §4, §5; screen-inventory AD-02 to AD-05; schema-gaps §7; CLAUDE.md (button rule, known gap).

**Verified**
- `tsc`, `eslint`, `check:contrast` (39 pairs, 0 failing) and `next build` are clean. New: `npm run check:availability` checks the timeline maths against a brute-force run of the overlap rule (`blockedFrom <= d && blockedUntil >= d`, blocking statuses only) for every product and day of the 7-month range, with the 1,200-product seed: **1,225 products, 259,700 product-days, 0 mismatches, no double-booking**. It also checks the brief's example (5-day rental + 2-day buffer = 7 days blocked) and a 1-day rental. The seed's deliberate late-return collision (E3) is reported as an alert, not a failure.
- Chrome (puppeteer, dev server, mock mode): **84 scripted checks, all passing, 0 console errors or warnings.** They cover:
  - **Create** end to end: empty-submit errors with focus, the minor-unit hint, two uploads plus a rejected `.txt`, keyboard reorder with focus and announcement, required alt text, duplicate SKU on the field, a duplicate barcode warning on scan, the unsaved-changes dialog, then save → product page → in the list.
  - **Edit**: price, custom buffer, clearing the sale price, stale-version banner keeping the edits, leaving through the guard, editing a product with a late-return collision.
  - **Deactivate**: single and bulk, including the upcoming-bookings second confirmation.
  - **List**: search by SKU and barcode, the size, status and available-between filters, selection across pages, change category.
  - **Detail**: the timeline (4 polki bookings, labels say rented and cleaning days, a bar opens the drawer, a quantity item shows the partly booked key), history, barcode.
  - **Labels**: copies → sheets; in print media only the sheets show, at 210 × 297 mm and 50 × 25 mm.
  - **Scale and layout**: 1,225 products, 24 rows in the DOM, paging under 1.5 s; no horizontal scroll at 390 px; grid CLS 0.004; empty, error and not-found states.
  - **Smoke**: every other admin route, the design system and the POS; the dashboard alert and global search links.
- axe-core (WCAG 2.2 A/AA + best practice) on 13 screens and states (list table, grid, selection, date dialog, new form with errors, overview, availability, the booking drawer opened from it, history, barcode, edit, labels, empty labels): **0 violations**.
- JsBarcode (~16 KB gz) loads only on the detail page (lazy) and the labels page, not the list.
- Bugs the checks caught and fixed: the URL sync dropped `?scenario=`; concurrent uploads could drop a photo; same-origin image paths failed validation; the new-product form counted as dirty on open (a spurious leave prompt); the stock check counted an overdue item's effective window; the detail page briefly showed pre-save values after an edit.
- Screenshots and sample PDFs: `docs/screenshots/phase-3/` (`labels-a4.pdf`, `labels-roll.pdf`).
- **Not run:** Lighthouse; a real label printer (true-to-size was checked in Chrome's print media only); live mode (no API yet).

### Service functions the backend must replace
| Service function | Endpoint | Mock behaviour to reproduce | Notes for the real handler |
|---|---|---|---|
| `api.products.list(query)` | `GET /api/products` | q on name/SKU/barcode; `size`/`colour` exact (case-insensitive); `availableFrom/To` → active rentable, free on every day of `[from, to + (bufferDays ?? default)]`; `ids`; sorted by name; cost price only for Admin | Use `lib/availability.ts` for the free check; index `sku`, `barcode`, `category`, `status` |
| `api.products.get(id)` | `GET /api/products/[id]` | `NOT_FOUND` | Cost price only for Admin |
| `api.products.create(input)` | `POST /api/products` | `productCreateSchema`; `DUPLICATE_SKU` / `DUPLICATE_BARCODE` `{ productId, field }` across all products, archived included; `usableQty = stockQty`, `status = active`, `version = 1` | Unique indexes on `sku` and `barcode`; audit `product.create` |
| `api.products.update(id, input)` | `PATCH /api/products/[id]` | `STALE_VERSION { current }`; `null` clears; `PRODUCTS_HAVE_BOOKINGS` when an active product leaves `active` without `confirmFutureBookings`; `STOCK_BELOW_BOOKED { maxBooked, day }` from stored windows; out of service needs `reason` | Audit price, deposit and status changes (api-contract §1); Staff may only set out of service |
| `api.products.bulk(input)` | `POST /api/products/bulk` | Skips no-ops with a reason; deactivate checks every product's upcoming bookings first, all or nothing | One transaction; audit each product |
| `api.products.byBarcode(code)` | `GET /api/products/by-barcode/[code]` | Upper-cased exact match; `UNKNOWN_BARCODE { code }` | Also used by the POS scanner (Phase 5) |
| `api.products.facets()` | `GET /api/products/facets` | Distinct sizes and colours, sorted | `distinct()` |
| `api.products.availability(id, { from, to })` | `GET /api/products/[id]/availability` | Blocking windows overlapping the range, effective `blockedUntil` for overdue items (D-89), extra fields per D-113, `freeByDay` | `src/services/mock/availability.ts` is the reference; move it to `lib/availability.ts` |
| `api.products.uploadImage(file, { onProgress, signal })` | `POST /api/uploads/product-images` | jpg/png/webp ≤ 5 MB, else `VALIDATION_FAILED`; returns a `blob:` URL | Store through the `ImageStore` interface (OQ-29); return an https URL; add its host to `images.remotePatterns` |
| `api.bookings.list({ productId, period })` | `GET /api/bookings` | `current` = blocking statuses, start ascending; `past` = the rest, newest first | — |

**Left / next phase must know**
- The mock DB lives in the tab: products created or edited survive client-side navigation only, and mock uploads are `blob:` URLs that die on reload.
- Not built: audit history on the product page (AD-10 / `GET /api/audit`), setting out of service with a reason (POS, Phase 7), barcode generation through `POST /api/barcodes` (the brief asked for "from SKU"), the PDF route `POST /api/labels` (browser print instead, D-112).
- The unsaved-changes guard can't catch the browser Back button (App Router limitation, D-109).
- Dev only: the "Dev states" button floats over the bottom-right corner, where the pager and the form's save bar sit. Production doesn't render it.
- Label stock sizes are code constants in `src/lib/labels.ts` (OQ-32 said *configurable*); move them to StoreSettings if the shop uses other stock.
- When the Phase 1 code lands: reconcile `src/validators/product.ts` with it and run schema-gaps §6 and §7.
- Owner to confirm D-99 to D-118. The ones that change data or behaviour: D-99 (SKU), D-100 (bulk, deactivating with bookings), D-101 (available-between counts the buffer), D-103 (upload endpoint), D-107 (stock floor), D-108 (inactive = archived), D-112 (browser printing).

## Phase 5: POS register and checkout on mock services (2026-11-09) ✅

**Done**
- **`/pos` register** (P-01, with P-03 checkout and P-04 confirmation on the same screen, D-136): three columns at tablet landscape and desktop. Left: one field for scanner and search with large result cards. Centre: the cart. Right: customer, totals, payment and the checkout button. Top strip (`PosStatusBar` in the shell): scanner status (Ready / Paused), scan-sound mute, held carts with a count, then the existing staff name and sign-out. Footer: shortcut hints and "All shortcuts (F1)".
- **Scanner capture** (`ScanField`, D-133): keys under 40 ms apart, 4 or more, then Enter = a scan. Printable keys are routed into the field when nothing (or a button) has focus, so scanning never needs a click; other text fields and open dialogs are never captured, and the strip says "Scanner paused". Feedback: status line (`aria-live`), one shake on error, beep or buzz (Web Audio, on by default, D-130), a pulse on the strip. Unknown barcode = an inline alert with the code, "Search by name instead" and, for Admin, "Create a product with this barcode" (`/admin/inventory/new?barcode=` now prefills it). Enter on typed text adds the exact SKU or barcode, or the only match; arrow keys move through the cards. A kiosk QR `TBV-WL:<code>` opens the wishlist loader.
- **Cart** (`CartPanel`): per line, Sale/Rental toggle (an option the product doesn't allow is disabled with the reason), quantity capped at what's free (one-of-a-kind items show "Qty 1"), price and deposit, a dates button with the cleaning-buffer note, "Use these dates for all rentals", remove with Undo. Lines animate in and out with the `cartLine` preset; an active line is marked with a bar.
- **Live availability** (`useCartAvailability`, D-121): one `POST /api/availability/check` for the whole cart, in cart order, refreshed every 30 s and on focus. States per line: Choose dates · Checking… · Available · Available, last one · **Unavailable**, with each conflicting window ("Booked 12–14 Nov, cleaning until 16 Nov", "Out with a customer", "Line 1 of this cart already holds 1"), "Next free: …" (one click moves the dates), "Set quantity to N", "Pick other dates". One shake when a line turns unavailable. Not available (inactive, removed) asks to remove the line. Checkout is blocked until every line is clear.
- **Dates modal** (`RentalDatesModal`, D-135): two-month `DateRangePicker` with the booked / cleaning / buffer legend, booked days from the product's availability (quantity-aware), "Apply these dates to all N rental lines".
- **Customer** (`CustomerPanel`, `CustomerQuickAdd`, D-125): search by phone or name (combobox), recent customers on this terminal, a quick-add drawer (name, phone, optional email, measurements in cm, notes), `DUPLICATE_PHONE` → "Use <name>". Required for rentals.
- **Totals and payment** (`CheckoutPanel`, `src/lib/pricing.ts`, D-122 to D-126): subtotal, discount (Admin any; Staff up to `staffMaxDiscountPercent`, which is 0 in the seed, so disabled with the reason), tax (inclusive "Includes GST 18%" or exclusive), total; **security deposit shown apart**, collected at pickup unless "Collect the deposit now"; payment method from settings, partial amounts (rentals only; sales in full), split payment (up to 4), cash received → change due, "Reserve without payment" when allowed, rental terms checkbox + terms text, "Paying now" and "Balance due at pickup". The panel lists what's left to fix; each item jumps to it.
- **Checkout**: the payload is built and validated with `bookingCreateSchema` before the call, sent with an `Idempotency-Key` that is reused for retries of the same cart (E11, E21), button loading → drawn check (0.5 s) → confirmation. Errors stay in the panel: race lost (`BOOKING_CONFLICT`, the line is re-checked and flagged), stock, unavailable product, network ("Try again sends the same checkout").
- **Confirmation** (`Confirmation`): order number, what was sold and rented (with dates), total, paid, balance, deposit; **Print invoice** (browser print of the receipt only, A4), **Email invoice** (address modal), **New sale**; receipt preview = the Phase 9 template placeholder. A scan here starts the next sale (D-137).
- **Hold and resume** (`HeldCartsDrawer`, D-138), **Load wishlist** (`WishlistModal`, mocked codes, D-134), **shortcut sheet** (`ShortcutsModal`, D-132).
- **State**: `usePosCart` (Zustand 5.1, persisted, selectors only, D-128) and `usePosScanner` (transient). `PosCartHydrator` in the shell rehydrates after mount and on changes from another tab.
- **Code split**: dates, quick add, discount, wishlist, shortcuts, held carts and the confirmation are `lazyComponent`s, preloaded on hover or focus (the confirmation while idle). `loading.tsx` is the register's three-column skeleton.
- **Shared changes**: `Button lift={false}`, `SegmentedControl` disabled options and a per-instance indicator (D-131); `ProductForm initialBarcode`; `StoreSettings.rental.minAdvanceBp` (D-123); `CustomerDTO.measurements`; new error codes in `ApiErrorCode`; mock `MockOrder.totals` (orders snapshot tax and discount). Package: `zustand` 5.1.0.
- **Docs**: DECISIONS D-119 to D-138; api-contract §2 (`DUPLICATE_PHONE`, conflict details), §3.4, §3.5, §3.6, §3.9 (`/api/settings/pos`), §4; screen-inventory P-01 to P-03; open-questions OQ-14, OQ-24; CLAUDE.md known gap.

### Edge cases on the POS and their visible state
| # | Case | What the register shows |
|---|---|---|
| E1 | Two terminals book the same item | Advisory check every 30 s; at checkout the handler re-checks. `?scenario=conflict` makes "another terminal" book the first rental line just before commit: panel error "Someone just booked an item for these dates", the line turns Unavailable with the window and next free dates, the cart is kept. |
| E3 | Item still out (overdue) | Its window is extended to today + buffer, so a line for the next days shows "Out with a customer: …". |
| E7, E25 | Price or settings changed mid-cart | Product snapshots refresh from the server; totals follow; a toast says when store settings changed. The order re-prices at commit. |
| E8 | Quantity > 1 | Stepper capped at the free units; "Only 1 of 2 free" + "Set quantity to 1"; "last one" badge. |
| E9 | Backdated booking | The picker starts at today; the handler refuses Staff (`BACKDATE_NOT_ALLOWED`) and needs a reason from Admin. |
| E10 | Unknown barcode | Inline alert with the scanned code; search by name; Admin: create the product with that barcode prefilled. |
| E11 | Network or power loss | Offline banner; checkout, new customers and wishlist look-up disabled with the reason; scans of items already looked up still work; the cart, held carts and checkout key survive a reload; a network failure at checkout offers a safe retry. |
| E12 | Wishlist item unavailable | Greyed out, struck through, with the reason; can't be ticked. |
| E14 | Wishlist loaded twice | "Already loaded" with who loaded it; Add is disabled. |
| E18 | Store-local today | The picker, availability and pricing use `toStoreDay()` in the store timezone. |
| E19 | Product deactivated while in a cart | The line says it isn't available any more and asks to remove it; checkout blocked. |
| E21 | Double-tap | The button locks while submitting; the same idempotency key replays the first answer. |
| E27 | 1-day rental | Allowed (start = end); the line says "1 day" and the buffer note. |

### Mock calls the backend must provide
Mocks are in `src/services/mock/`; the live clients in `src/services/*.ts` are written, so the handlers can replace them without screen changes.

| Service function | Endpoint | Mock behaviour to reproduce | Notes for the real handler |
|---|---|---|---|
| `api.settings.getPos()` | `GET /api/settings/pos` | Any signed-in user; the subset in `PosSettings` (D-127) | Never cost or user data; `minAdvanceBp` defaults to 0 |
| `api.products.byBarcode(code)` | `GET /api/products/by-barcode/[code]` | Upper-cased exact match, `UNKNOWN_BARCODE { code }` | Unique index on `barcode` (Phase 3) |
| `api.products.list({ q, status: 'active', pageSize: 12 })` / `({ ids })` | `GET /api/products` | Search for the result cards; `ids` refreshes cart snapshots | Cost price omitted for Staff |
| `api.products.availability(id, { from, to })` | `GET /api/products/[id]/availability` | `freeByDay` + windows with `endDate`, for the picker over 240 days | Same as Phase 3 |
| `api.availability.check({ lines })` | `POST /api/availability/check` | `checkCart()` in `src/services/mock/availability.ts`: sale and rental lines, cart order, effective windows for overdue items, statuses, conflicts, `nextAvailableStart` (D-121) | Pure function, no Mongoose: move it to `lib/availability.ts`; `npm run check:checkout` is the reference test |
| `api.customers.list({ q, pageSize: 8 })` | `GET /api/customers` | q on name, phone (4+ digits match), email | Index phone digits |
| `api.customers.create(input)` | `POST /api/customers` | `customerCreateSchema`; `DUPLICATE_PHONE { customerId, name }` on the same last 10 digits | Store measurements in cm (D-125) |
| `api.orders.create(input, { idempotencyKey })` | `POST /api/orders` | See `src/services/mock/orders.ts`: replay by key; `bookingCreateSchema`; product active and mode allowed; backdate rule; re-price with `priceCart` and the sent per-line discounts; Staff discount limit (`FORBIDDEN`); methods in settings; sales paid in full; advance ≥ `minAdvanceBp`; no overpayment per kind; `checkCart` (BOOKING_CONFLICT / STOCK_INSUFFICIENT / PRODUCT_UNAVAILABLE with details); invoice number from the counter; one booking for all rental lines with snapshot price, deposit and buffer; payments (rental and deposit tied to the booking); sale lines reduce stock; wishlist gets the order id | **One Mongo transaction**: bump `product.version` for every product in the cart, re-run the check inside it, `$inc` the Counter, insert Order, Booking, Payments; store the idempotency key with a unique index and return the stored response on replay; audit discounts and payments |
| `api.orders.get(id)` | `GET /api/orders/[id]` | Totals come from the order's snapshot | — |
| `api.bookings.get(id)` | `GET /api/bookings/[id]` | Lines with dates for the confirmation | — |
| `api.orders.email(id, { to? })` | `POST /api/orders/[id]/email` | Defaults to the customer's email, `VALIDATION_FAILED` when there's none; returns `{ queued, to }` | Resend/Nodemailer with the Phase 9 template |
| `api.wishlists.get(code)` | `GET /api/wishlists/[code]` | Seeded codes (D-134); `WISHLIST_NOT_FOUND`, `WISHLIST_EXPIRED`; items with `available` and `reason` | Phase 8; rate-limit look-ups |
| `api.wishlists.claim(code)` | `POST /api/wishlists/[code]/claim` | `WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }` | Atomic `findOneAndUpdate` on `status: 'open'` |

**Verified**
- `tsc --noEmit`, `eslint .` (React Compiler rules), `check:contrast` (39 pairs, 0 failing), `check:availability` (1,225 products, 259,700 product-days, 0 mismatches) and `next build` are clean.
- **New `npm run check:checkout`**: 3,000 random carts over the seed (7,568 lines, sales and rentals, 1–3 units, dates around today): every line `checkCart` accepts fits the overlap rule by brute force, every line it refuses really would overbook, every suggested next start is free; plus the Polki booked-out case, a second line inside the first line's cleaning buffer, the 5-day rental = 7 blocked days, and pricing (allocation sums exactly, inclusive tax keeps the total, per-day rentals, deposits untaxed, payments fill sale then rental). **0 problems.**
- `/pos` renders on the server with a mock Staff session (skeleton, top strip, shortcut footer); Staff on `/admin/inventory/new` is redirected.
- **Browser checks** (`scripts/e2e/pos.mjs`, headless system Chrome against the dev server, mock mode): **48/48 passing, 0 console errors or warnings.** They cover the definition of done end to end: login, scan with nothing focused, F4 → dates picked with arrow keys and Enter, refocus after the dialog, a second scan copying the dates, F3 phone search, F4 → terms, Space, F4 → confirmation with an invoice number. Then a scan on the confirmation, a cash sale with change, the Polki conflict with the booked window, next-free dates and disabled checkout, unknown barcode, a scan typed into the customer field staying there, refresh keeping the cart, hold and resume, F8 + Undo, the F1 sheet, Staff discount disabled, claimed and partly unavailable wishlists, offline scans, the E1 race as Admin with a 10% discount, and the 1024 × 768 layout (no horizontal scroll, checkout button visible). Run it: `npm i --no-save puppeteer`, `npm run dev`, then `node scripts/e2e/pos.mjs` (set `CHROME_PATH` to use an installed Chrome). Not run: Lighthouse, axe, a real scanner and speaker.

### Fix: the register stayed on its skeleton after login (2026-11-09)
- **Symptom:** after signing in as Staff, `/pos` showed the skeleton and the register appeared only much later (in headless Chrome: never within 60 s; in a real window, when it next regained focus). A hard reload was fast.
- **Root cause:** `CacheGuard` in `src/components/DataProvider.tsx` emptied the whole SWR cache with `revalidate: false` whenever the session's user id changed, including signed out → signed in. The session provider learns about the new user from a check that lands *after* `/pos` has already sent its first request (`GET /api/settings/pos`) with the new session. The wipe hit that request mid-flight, SWR discarded its answer (a mutation started after the request), and nothing asked again until a focus revalidation. The register waits for those settings, so it stayed on the skeleton.
- **Fix (D-139):** clear only when a signed-in user signs out or is replaced by another; when replaced, refetch the queries on screen at once. Signing in from signed out leaves the cache alone (nothing user-specific was cached while signed out).
- **Measured** (headless Chrome, dev server): Enter on the login form → register on screen **never within 15 s before, 1.6 s after** (that includes the mock sign-in's 450 ms and dev compilation); a reload of `/pos` shows it in 0.2–0.3 s; admin login → dashboard 1.6–1.9 s (the dashboard escaped the bug because its first request goes out after the session update).
- Found by the same browser run and fixed: a scan on the confirmation was lost under React Strict Mode (the queued code was taken in an effect that Strict Mode cancels and re-runs; `ScanPanel` now takes it inside the timer); in customer search, Enter within the 200 ms debounce committed a *recent* customer for the old empty query (`CustomerPanel` now only offers options that match the text in the field).

**Left / next phase must know**
- Run axe on `/pos`. Still open from this phase: `/pos` ships zod (~1.3 MB in dev, the admin pages ship none, D-92) because `CheckoutPanel` and `CustomerPanel` import `src/validators/booking` and `customer` at the top level; load the validator at submit time and move the constants to a zod-free module.
- Settings UI: `rental.minAdvanceBp` isn't editable yet (seed 0). `staffMaxDiscountPercent` is in the schema but not on a Settings tab.
- Not built: P-04 `/pos/orders/[id]` as its own route and P-05 orders list (the confirmation lives on the register; after a power loss, find the order in Admin → Bookings for now), invoice PDF (Phase 9, D-24), quote endpoint `POST /api/orders/quote` (the register prices locally with the same module), split rental/sale customer rules beyond "rentals need a customer", held-cart expiry.
- The scan field treats ≥ 4 keys under 40 ms then Enter as a scan. If a real scanner is slower (Bluetooth ones can be), raise `SCAN_GAP_MS` in `ScanField.tsx`.
- `checkCart` and `effectiveWindow` live in `src/services/mock/availability.ts` until the Phase 1 `lib/availability.ts` lands; move them there and point both the mocks and the handlers at it.
- The mock DB lives in the tab: orders made at the POS show up in Admin only in the same tab, and a full reload re-seeds (the persisted cart survives, but an order id from before a reload won't load on the confirmation: it shows the "saved but didn't load" state).
- Owner to confirm D-119 to D-138. Those that change data or behaviour: D-119 (one booking per checkout), D-121 (sales leave future bookings their units), D-123 (reserve without payment), D-124 (discount split and limits), D-125 (phone required, duplicate phones refused), D-130 (sound on by default).

## Phase 7: After the sale — bookings, pickups, returns, customers (2026-11-09) ✅

**Done**
- **Access** (D-140): Staff can open `/admin/bookings` and `/admin/customers` (and their detail pages); the rest of `/admin` stays Admin-only. `roleCanAccess` + `STAFF_ADMIN_PATHS` drive the proxy, `RequireRole` (now per path in `AdminShell`) and the sidebar (Dashboard and Inventory are admin-only items; an empty group drops its heading). The POS nav's Bookings, Calendar and Customers point at these screens.
- **`/admin/bookings`** (AD-11): status tabs with counts (All, Reserved, Picked up, In cleaning, Completed, Cancelled; `GET /api/bookings/counts`, D-157), search by order id, customer or phone, Due filter, date presets (today, this week, next 7 days, this month, a chosen range in a modal) with "both days included". View switcher, all in the URL:
  - **List**: order, customer and phone, items, dates, status + days late, payment status, deposit held, booked; rows open the booking.
  - **Calendar** (D-142): month (pickups and returns per day, 3 + "N more" that opens the week) and week (every pickup and return per day); overdue returns in red with words.
  - **Timeline** (D-142): rows = products, bars = effective blocking windows (`GET /api/calendar`), solid rental coloured by status with an icon, hatched cleaning buffer, overdue = red edge + clock, **clash** = days a product needs more units than it has, banded red with a "Clash" badge and a summary line above. 2 weeks / 6 weeks / 3 months, earlier / today / later, "Only items with bookings". Rows virtualised in blocks of 12.
- **`/admin/bookings/[id]`** (AD-11d, D-141): order id, status pill, payment status, days late, deposit held; items with rental dates and the cleaning window (or "still out", "cleaned"); pickup and return records with photos; the **history** (who did what and when, oldest first, payments included); **Actions** card from `bookingActionState` (`src/lib/booking-actions.ts`, the state machine as a pure function); disabled actions show their reason as text under the button; **Payments** panel (rental, extension fees, late fees, damage charges, paid, balance; deposit due, held, refunded; the ledger, with deposit offsets labelled); **Notes** (edit). Late-return collision banner (E3), cancellation banner.
- **Dialogs** (each lazy, preloaded on hover/focus; every money action sends an `Idempotency-Key`, D-162):
  - **Pickup** (T4, D-143, D-145): required photo-ID confirmation + optional note, the rental balance and deposit prefilled with a method each, a shortfall warning; Admin-only "hand over with money still due" with a reason; optional condition photos.
  - **Return** (T6/T6a, D-146, D-147, D-151, D-161): tick the items that came back (partial return), condition good / needs repair / damaged / lost (anything but good needs a description, a charge and optional photos; lost starts at the item's deposit), late days and late fee per line from settings (grace days shown), early returns say unused days aren't refunded, Admin can change or waive the late fee with a reason or record an earlier return day with a reason. **Deposit calculator**: deposit held (or the returned items' share) − late fees − charges = suggested refund; the refund is editable up to what's refundable, and a different amount needs a reason; what the deposit doesn't cover can be collected or left as balance. After saving, any collision with a later booking is listed (E3).
  - **Extend** (T3, D-160): +1/+2/+3/+7 days or a day picker; a dry run prices it (snapshot daily rate, pro rata for per-rental items, D-154) or explains the conflict: which item, which booking (linked) and from when, the cleaning days, and the latest possible end with "Extend to … instead", or "can't be extended". Days past the limit are greyed, and the button stays disabled on a conflict. The fee can be paid now or added to the balance.
  - **Cancel** (T5, D-144): reason (customer request, no-show, store error, other + details), refunds of rental paid and deposit held, chosen by staff and capped; destructive confirm with focus on "Keep booking".
  - **Mark cleaned** (T7, D-149): says how many cleaning days it frees early and then requires a reason.
  - **Add payment** (what's still due by kind, method, reference) and **Refund** (Admin: money paid or deposit held, with a reason).
- **`/admin/customers`** (AD-12, D-155): search by name, phone (digits) or email; filter Upcoming booking / Has an item out / Balance due / Deposit held / No bookings yet; columns for bookings, next date, balance, last visit; "Possible duplicate" badge.
- **`/admin/customers/[id]`** (AD-12d): name, phone, email, customer since; total spend, bookings, deposit held, balance due; possible-duplicate card with a side-by-side review whose merge button is disabled with the reason (UI stub, D-156) and "Not a duplicate"; Upcoming (pickups and items due back); booking history table; contact details (edit, duplicate phone links to the other customer); **measurements** with "measured on" (day picker, no future days) and a history table (D-152); **ID proofs** upload / view (5-minute link, audited) / remove (Admin), with a visible "Stored privately" note (D-153); notes.
- **Service layer**: `api.bookings` gained `counts`, `update` (notes), `pickup`, `return` (+ dryRun), `extend` (+ dryRun), `cancel`, `complete`, `calendar`, `uploadPhoto`; `api.orders` gained `addPayment`, `refund`; `api.customers` gained `get`, `update`, `duplicates`, `uploadIdProof`, `idProofUrl`, `removeIdProof`, and `list` takes `filter`. Live clients are written. New error codes in `ApiErrorCode`.
- **Pure modules**: `src/lib/rental-fees.ts` (late fee, extension fee, deposit suggestion, ledger split), `src/lib/booking-actions.ts`, zod-free constants `src/lib/booking-constants.ts` and `src/lib/customer-constants.ts`. Validators: `bookingNotesSchema`, `pickupSchema`, `returnSchema`, `extendSchema`, `cancelSchema`, `completeSchema`, `orderPaymentSchema`, `refundSchema`, `customerUpdateSchema`; `rental.earlyPickupDays` in settings; `PosSettings.rental` now includes `lateFee` and `earlyPickupDays`.
- **Mock data**: booking lines snapshot `priceUnit` and `rentalDays`; seed pickups, returns (with late fees per line), cancellations, completions and an audit trail; notes on Aditi's overdue booking; measurements with history for three customers; a sample ID proof; two duplicate customers (D-156). Balances now include extension, late and damage charges. `?scenario=bulk` also seeds back-to-back bookings over the bulk products (2,252 windows in the 7-month check).
- **Shared changes**: `DayPicker` (new, single day on the range picker's calendar, plain styling); `DateRangePicker` gains `summary` and `neutral` and now says "1 day"; `StatusPill` exports `STATUS_META`; `PaymentList` labels deposit offsets and references; `BookingDrawer` footer links to the booking page (replaces the disabled Phase 7 button); `OrderDrawer` links straight to bookings; `Brand` gets the missing space ("The Bridal Vault"); `UserMenu`'s trigger is named by its content (WCAG 2.5.3). Skeletons `BookingDetailSkeleton`, `CustomerProfileSkeleton`; `loading.tsx` for both new routes; the bookings prefetch also warms the tab counts.
- **Docs**: DECISIONS D-140 to D-163; api-contract §3.5 to §3.7, §4, §5; screen-inventory §0, AD-11/AD-11d/AD-12/AD-12d, P-06 to P-11 and P-13/14 marked as served by them; schema-gaps §8; open-questions OQ-09, OQ-20, OQ-43; CLAUDE.md known gap.

### Edge cases and their visible state
| # | Case | What the screens show |
|---|---|---|
| E2 | Extension collides with the next booking | Extend dialog: "Can't extend to …" with the item, the other booking (link) and its start, the cleaning-days rule, the latest possible end and a button for it; "This booking can't be extended" when there's no room; confirm disabled. |
| E3 | Late return collides with the next booking | Booking page banner "Still out, and a later booking needs it"; the return is saved anyway and the dialog then lists the collision; the timeline bands the clash days. |
| E4 | Early return | "N days early (unused days aren't refunded)"; the window shrinks to the return + buffer. |
| E5, E6 | Damaged / lost | Description required; charge (lost starts at its deposit); the unit goes out of service or out of stock (audited on the product); later bookings flagged as collisions. |
| E11 | Offline | Every action on the booking page and every edit on the profile is disabled with "You're offline. This needs a connection." |
| E15 | Deposit refund > held | The field caps at what's refundable; the handler refuses `DEPOSIT_REFUND_EXCEEDS_HELD`. |
| E16 | Action on cancelled / completed | No actions offered; the card says why; the handler refuses `INVALID_TRANSITION`. |
| E17 | Partial return | Untick items; booking stays Picked up; only those items' deposits are refundable. |
| E21 | Double tap / retry | One Idempotency-Key per attempt; a replay returns the first answer and records nothing new (checked). |

### Service functions the backend must replace
| Service function | Endpoint | Mock behaviour to reproduce | Notes for the real handler |
|---|---|---|---|
| `api.bookings.counts(q)` | `GET /api/bookings/counts` | Same filters as the list, one count per status + all | One `$group` |
| `api.bookings.get(id)` | `GET /api/bookings/[id]` | Detail + payments + returns + audit (incl. its payments) + `collisions`; T7a auto-complete on read | Collisions = later blocking bookings whose days are short of units (effective windows) |
| `api.bookings.update(id, { notes })` | `PATCH /api/bookings/[id]` | Audited `booking.notes` | — |
| `api.bookings.pickup` | `POST …/pickup` | ID check required; balance (if `requireFullPaymentAtPickup`) and deposit must be paid or Admin overrides with a reason; `PICKUP_TOO_EARLY` from `earlyPickupDays`; idempotent | Transaction: payments + status + audit |
| `api.bookings.return` | `POST …/return` | `quoteFor` in `src/services/mock/bookings.ts` is the reference (per-line late fee, override spread, partial refundable, `settleReturn` ledger, unit out of service / lost, window = return + buffer, collisions); dryRun writes nothing | Transaction; product `usableQty` change audited |
| `api.bookings.extend` | `POST …/extend` | `checkCart` over open lines with `excludeBookingId` and each line's own buffer; `latestEnd` by stepping day by day; fee via `extensionFeeFor` | Re-check inside a transaction that bumps `product.version` (E1) |
| `api.bookings.cancel` / `complete` | `POST …/cancel`, `…/complete` | D-144, D-149 rules; refunds capped | — |
| `api.bookings.calendar(q)` | `GET /api/calendar` | Effective windows overlapping the range, `overdue`, products rentable or with windows, `q` | Index line `blockedFrom/blockedUntil` |
| `api.bookings.uploadPhoto` | `POST /api/uploads/booking-photos` | jpg/png/webp ≤ 5 MB → `blob:` URL | Private storage, signed URLs |
| `api.orders.addPayment` / `refund` | `POST /api/orders/[id]/payments`, `…/refunds` | Booking-bound balance or deposit due; refund Admin-only, `kind` deposit_refund capped at held; refundable excludes deposit offsets; idempotent | Append-only; audited |
| `api.customers.list({ q, filter })` | `GET /api/customers` | `CustomerListItem` stats, filters, `duplicateCount` | Aggregate per customer; index phone digits and email |
| `api.customers.get` / `update` | `GET`/`PATCH /api/customers/[id]` | Profile; `DUPLICATE_PHONE` on change; measurements entries (newest day current); total spend excludes deposits and offsets | Audit `customer.update` |
| `api.customers.duplicates` | `GET …/duplicates` | Last 10 phone digits or same email | — |
| `api.customers.uploadIdProof` / `idProofUrl` / `removeIdProof` | `POST/GET/DELETE …/id-proofs` | jpg/png/webp/pdf ≤ 5 MB; 5-minute link; views audited; remove Admin-only (UI) | **Private bucket**, never a public URL in a DTO |

**Verified**
- `tsc --noEmit`, `eslint .`, `check:contrast` (all pairs AA), `check:availability` (1,225 products, 2,252 windows, 259,700 product-days, 0 mismatches), `check:checkout` and `next build` are clean.
- **New `npm run check:bookings`: 328 checks, all passing.** Fee maths on worked examples; the action matrix for every status × action (allowed only where §3 allows it, a reason whenever not, nothing offline, nothing out of cancelled or completed, staff cancel limit, early pickup days); and the real mock handlers end to end: reserved → picked up → returned → completed with every guard (ID check, balance due, staff override refused, idempotent replay records nothing), an extension priced by dry run, an extension into Pallavi's maroon booking refused with `latestEnd` = the last day that keeps the cleaning buffer free, the polki booking that can't move at all, a late partial return with damage (late fee per line, partial refundable deposit, fees paid from the deposit, the E3 collision with Sneha reported, the unit out of service), refund and waiver refusals, cancel rules, then §6 invariants on the whole DB (no double-booking on stored windows except the reported late-return collision, deposits never negative, refunded ≤ taken, every status change audited).
- **New `scripts/e2e/bookings.mjs`: 43/43 on the production build and on the dev server, 0 console errors.** Staff opens bookings, tabs and counts, search, detail; pickup (stopped without the ID check, then confirmed); extension dry run and 7 free days; return with the condition prompt; mark cleaned early (reason required); history with names; the polki extension blocked with the explanation and disabled confirm; picked-up cancel explains why; offline disables everything with the reason; timeline bars, hatching and the clash; calendar month and week; customers search by name and phone, duplicate badge, profile sections, privacy note, merge stub, new measurements into the history, ID proof upload, Staff can't remove ID proofs; Admin sees the E3 banner, the late fee worked out (3 days × ₹1,000.00), the waiver option and the reason prompt for a changed refund. Run it: `npm i --no-save puppeteer`, `npm run dev`, `node scripts/e2e/bookings.mjs [base URL]`.
- **Timeline at scale** (`?scenario=bulk`, production build, headless Chrome): 811 items and 2,252 bookings in 3 months, about 36 rows in the DOM; scrolling the whole list: median frame 16 ms, p95 24–29 ms, max ≈ 110 ms (dev build: median 25 ms, p95 ≈ 50 ms). First paint 3.6–5 s, almost all of it the mock building the bulk seed in the browser.
- **axe-core 4.14** (WCAG 2.0/2.1/2.2 A and AA + best practice) on 12 screens and dialogs (list, calendar month and week, timeline, booking detail with collision, return, extend, refund, customer profile, merge review, measurements, customers list): **0 violations** after fixing what it found (calendar chips under 24 px, week headings and landmarks, the wordmark's missing space, the user menu's label-in-name, the timeline bar labels).
- No horizontal scroll at 390 px on any new route. POS regression `scripts/e2e/pos.mjs`: **48/48**.
- Not run: Lighthouse, a real scanner or camera for photos, live mode (no API yet).

**Left / next phase must know**
- Not built: editing a reserved booking's dates (T2, `PATCH` with `BookingDatesInput`); invoice void (E26); the customer merge endpoint (the UI is a stub) and customer delete/anonymise; the audit log page (AD-10); `earlyPickupDays` and `minAdvanceBp` on the Settings tab; a POS-styled booking screen (the POS links to the admin ones).
- Staff in the admin shell: the global search still offers product results, which link to admin-only inventory pages (they land on the 403 panel). Hide product results for Staff when the search gets roles.
- Pre-existing: the POS nav links to `/pos/orders` (P-05, not built); production prefetches it and logs a 404. The e2e lists it as a known missing route.
- The mock DB still lives in the tab: a full reload re-seeds it, so test flows move by clicking. Uploaded photos and ID proofs are `blob:` URLs that die on reload.
- "Deposit offset" is a reserved payment method name: keep it out of `paymentMethods` (the Settings tab doesn't block it yet), and reports must count those fee entries as revenue and leave the paired deposit entries out of cash.
- `checkCart`, `effectiveWindow` and the return/extend rules still live in `src/services/mock/*` until the Phase 1 `lib/availability.ts` lands; the fee maths are already in `src/lib/rental-fees.ts`.
- Owner to confirm D-140 to D-163. The ones that change rules or data: D-140 (Staff in /admin), D-143 (pickup money and override), D-144 (staff cancel until the start day), D-145 (ID check required), D-146 (conditions, units out of service), D-147 (late fee per line), D-151 (deposit offset entries), D-153 (ID proof storage), D-160 (extension latest end).

## Phase 8: Client kiosk (2026-11-10) ✅

**Done**
- **Routes** (`(kiosk)` layout = `KioskShell` + `KioskSession`): `/kiosk` attract (K-02), `/kiosk/catalogue` (K-03, K-04 opens over it), `/kiosk/wishlist/[code]` handoff (K-06); the wishlist (K-05) is a drawer on every browsing screen (D-176). `loading.tsx` for both new routes. `/kiosk/pair` keeps its placeholder plus a mock-only demo pairing button (D-181).
- **`KioskSession`** (`src/components/kiosk/KioskSession.tsx`): kiosk settings (`GET /api/kiosk/settings`), store-today, money (whole amounts without `.00`, D-178) and dates, the wishlist drawer, a polite live region, `resetSession()`; the lockdown (D-180: density and `kiosk-lock` on `<html>`, no zoom, pull-to-refresh, context menu, selection or drag); the idle timer (D-175) with `IdleWarning` (10 s countdown ring); `StaffExit` (D-170).
- **K-02 attract** (`AttractScreen`): black, white serif, cherry accents; featured pieces (D-171) crossfade in an arch with a slow zoom (none with reduced motion), piece name under it; touch anywhere or "Touch to begin"; prefetches K-03 data, route and code (D-174); offline line; wordmark in the arch when there's nothing featured.
- **K-03 catalogue** (`Catalogue`): search for the on-screen keyboard (64 px, `inputMode`/`enterKeyHint=search`, no autocorrect, Enter closes the keyboard, clear button, 300 ms debounce); category and To rent / To buy chips in one swipeable row; Filters drawer (style tags, colour, size, price bands D-177) with a live "Show N pieces" count; sort (newest, price both ways, name; price sorts hidden when prices are); removable active-filter chips and Clear all; count with `aria-live`. Infinite grid (D-172) 2/3/4 columns, staggered reveal once per customer (`reveal.ts`), cards with lift + image zoom and shadow only on the pressed or hovered card, heart pop, blurred placeholders (D-168). States: skeleton grid, dimmed refilter, nothing matches, catalogue empty, error with retry, offline, "Load more" after a failed page, "That's everything".
- **K-04 detail** (`ProductDetail`, Radix dialog, full screen): gallery (`KioskGallery`: finger-follow swipe with edge resistance and flick, spring to the photo, pinch zoom 1–4× around the fingers, pan when zoomed, double-tap zoom in/out, arrows, thumbnails, keyboard arrows; motion values only, no React work per move), category and mode, name, Rent / Buy prices or "Ask our team about prices", Add to wishlist / In your wishlist, **Check my wedding date** (`DateCheck`, D-166: range picker starting from the wishlist's event date, ≤ 30 days, answer Free / Not free / sale only, "nothing is held", offline disabled), colour, size, category, style tags, description. Opens instantly from the card's data and offline; removed piece and error states.
- **K-05 wishlist drawer** (`WishlistDrawer`): rows with photo, prices, remove (animated out), note per item (≤ 200), event date (day picker), "Add my phone number" (opt-in, validated with the customer phone rule), Send to staff with one Idempotency-Key per attempt; items that went away are removed and explained; offline keeps the list and disables sending; empty state.
- **K-06 handoff** (`Handoff`): drawn check, "Your wishlist is with us", the code in six large boxes (sans, lining figures, spelt out for screen readers), QR (`QrCode`, `uqr`, D-179), "Valid until …", item count, Done (reset) / Keep browsing; expired and not-a-code states; after a reload it still shows the code and QR from the address.
- **Staff exit** (`StaffExit` + lazy `StaffDialogs`): hidden 80 px corner over the wordmark, 2 s hold (a faint ring only after 0.6 s), PIN pad 4–8 digits (taps or keys), wrong PIN shakes and says tries left, lockout countdown, offline message; Staff options: Open the POS, Open Admin, Restart the kiosk, Back.
- **Store** `useKioskWishlist` (D-183). **Hook** `useInfiniteList`. **Service** `api.kiosk` (live client + mock), `api.wishlists` mock reworked (items with notes, phone, created lists shared via localStorage, claims persisted). **Validators** `src/validators/kiosk.ts`; `phoneSchema` exported from customer; `kioskSettingsSchema` + `StoreSettings.kiosk`; product `tags`, `featured`.
- **Admin**: Settings › Kiosk tab (show prices, idle seconds, write-only exit PIN); product form "Style tags" and "Feature on the kiosk welcome screen". **POS**: the wishlist loader shows each item's note and the phone; `/pos?wishlist=<code>` (D-182).
- **Shared changes**: `Button`/`IconButton` ≥ 56 px under comfortable density (D-173); `ProductImage` `blurDataURL`; `formatMoney` `wholeWithoutMinor`; `Switch` reserves the longer state label (it clipped "Shown" before); mock image generator writes `src/services/mock/image-placeholders.ts`. Package: `uqr` 0.1.3.
- **Docs**: DECISIONS D-164 to D-183 (D-25 superseded); api-contract §1 (device scope, `INVALID_PIN`), §3.8, §4, §5; screen-inventory K-02 to K-06, P-02; schema-gaps §4 Wishlist and §9; open-questions OQ-11, OQ-12, OQ-44 and the date-availability row.

### Brief vs earlier defaults (the brief wins; recorded)
| Topic | Before | Now |
|---|---|---|
| Date availability on the kiosk | No (D-25) | Yes/no check only (D-166) |
| What the kiosk collects | First name + event date, no phone (OQ-12) | Event date, notes, phone only if the customer opts in (D-167) |
| Idle | 90 s + 10 s (OQ-44) | 60 s (configurable) + 10 s (D-175) |
| Prices | Shown, per-product `showOnKiosk` (OQ-11) | Plus a store-wide hide switch (D-169) |
| Code | 6 chars | Still 6 (brief allows 4–6) |

### Offline: what works and what degrades
| Works offline | Degrades |
|---|---|
| Everything already loaded in this session: catalogue pages and filter combinations seen, product details opened (photos the browser has cached), the wishlist (kept in sessionStorage), notes, event date | Unloaded filters, searches, pages and products ("We're offline for a moment"); date checks (disabled with the reason); Send to staff (disabled, the list is kept); the staff PIN can't be checked; a **full reload while offline** shows the browser's offline page (no service worker yet). The idle reset never reloads, so the cache survives customers. |

### Wishlist contract the backend must implement
| Service function | Endpoint | Mock behaviour to reproduce (`src/services/mock/kiosk.ts`, `wishlists.ts`) | Notes for the real handler |
|---|---|---|---|
| `api.kiosk.settings()` | `GET /api/kiosk/settings` | storeName, locale, timezone, currency + digits, `kiosk.showPrices`, `kiosk.idleSeconds`, `wishlistTtlHours` | Device cookie or Admin session; `DEVICE_REVOKED` 401 |
| `api.kiosk.catalogue(q)` | `GET /api/kiosk/catalogue` | Visible = active + `showOnKiosk` + `usableQty > 0`; filters AND across, OR within; `priceMin <= price < priceMax`; prices only when shown; newest = createdAt desc | Public fields only (`KioskProductDTO`); never SKU, stock, cost, deposit |
| `api.kiosk.facets()` | `GET /api/kiosk/facets` | Categories with counts > 0, distinct colours, sizes, tags, price min/max (omitted when hidden) | Cacheable for a few minutes |
| `api.kiosk.featured()` | `GET /api/kiosk/featured` | ≤ 6 `featured` with a photo, else newest with a photo | — |
| `api.kiosk.product(id)` | `GET /api/kiosk/products/[id]` | `NOT_FOUND` if missing, inactive or hidden | — |
| `api.kiosk.availability(id, { from, to })` | `GET /api/kiosk/products/[id]/availability` | `checkCart` with one rental line, qty 1 → `free` / `booked`; sale-only → `not_rentable`; from ≥ today, ≤ 30 days, ≤ 2 years | Same overlap rule as checkout; rate-limit per device; never return windows |
| `api.kiosk.createWishlist(input, key)` | `POST /api/kiosk/wishlists` | Validate `wishlistCreateSchema`; past event date → `VALIDATION_FAILED`; gone items → `VALIDATION_FAILED { unavailableProductIds }`; code from the unambiguous alphabet, unique while live; `expiresAt = now + wishlistTtlHours`; same key → same answer | Store `deviceId`; phone only if sent; TTL index |
| `api.kiosk.verifyExitPin(pin)` | `POST /api/kiosk/exit` | `INVALID_PIN { attemptsLeft }`; 5 wrong → `RATE_LIMITED { retryAfterSec: 60 }` | Compare with the stored hash; audit `kiosk.exit` |
| `api.wishlists.get(code)` | `GET /api/wishlists/[code]` | Upper-cases; `WISHLIST_NOT_FOUND` / `WISHLIST_EXPIRED`; items with `available`, `reason`, `note`; `phone` | Staff/Admin only; `RATE_LIMITED` on code guessing |
| `api.wishlists.claim(code)` | `POST /api/wishlists/[code]/claim` | `WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }` | Atomic update `status: open → claimed` |
| `api.settings.update({ kiosk })` | `PATCH /api/settings` | `kiosk.exitPin` write-only (empty keeps it); response `kiosk.exitPinSet` | Hash the PIN; audit `settings` |

**Verified**
- `tsc --noEmit`, `eslint .`, `check:contrast`, `check:availability`, `check:checkout`, `check:bookings` (328) and `next build` are clean.
- **New `scripts/e2e/kiosk.mjs`: 48/48 against the dev server, 0 console errors or warnings**, landscape 1280 × 800 and portrait 800 × 1280 with touch: demo pairing, attract, tap to catalogue, 56 px minimum on every control (catalogue, detail, drawer, portrait), no horizontal scroll, placeholders, category / rent / search / style filter with the previewed count / price sort, heart and header count, detail prices, gallery arrow + swipe + double-tap zoom in and out, date check (free, and "Not free" for the booked-out polki), drawer note / event date / phone validation, send → 6-char code + QR + count + expiry, the list leaves the device, **the POS loads the code with the note and phone**, Done resets, staff corner (tap does nothing, hold asks), wrong and right PIN, reduced motion, offline browsing, the **real 60 s + 10 s idle reset**, unpaired devices sent to pairing.
- **New `scripts/e2e/kiosk-perf.mjs`** on the production build, 4× CPU slowdown, ~4G network, cache off: cold catalogue first card **1.05–1.25 s** (LCP 1.23–1.36 s; 1.34–1.41 s with `?scenario=bulk`), ~600 KB over the wire; attract → tap → catalogue **≈ 0.3 s**; grid scroll 59–60 fps (≤ 2 of ~265 frames over 20 ms, bulk too), card press 58–59 fps, drawer 60 fps, gallery swipe 60 fps, with and without reduced motion. Headless Chrome has no GPU: confirm on the real tablet.
- **axe-core** (WCAG 2.0/2.1/2.2 A/AA + best practice) on pair, attract, catalogue, filters, detail, date picker, wishlist, handoff: only `meta-viewport` (deliberate, D-180) after fixing label-in-name on the cards and the Wishlist button and an `aria-label` on a `<p>`.
- Admin: Settings › Kiosk saves (PIN validated), hiding prices removes them from cards, detail, sort and filters; product form shows Style tags and Featured; 0 console problems. Regression: `pos.mjs` **48/48**, `bookings.mjs` **43/43**.
- Not run: a real tablet (touch latency, GPU, on-screen keyboard overlap), a phone camera reading the QR, Lighthouse, live mode.

**Left / next phase must know**
- Not built: K-01 pairing and AD-07 Kiosk devices (device cookie, revocation); a service worker (offline after a reload); route handlers for everything above.
- The mock kiosk accepts any `tbv_device` cookie or an Admin session; the live handlers must verify the device token.
- The staff can't leave kiosk mode while offline (PIN is server-checked). If that matters, cache a hash on the device.
- Dates on the kiosk are advisory and can change before staff book (E1); the copy says nothing is held.
- `phone` on a wishlist is personal data: keep it only for the wishlist's life (TTL), and don't copy it into Customer without asking the customer.
- Owner to confirm D-164 to D-183, especially D-166 (date check exposure), D-167 (phone), D-170 (exit and PIN), D-171 (featured flag), D-180 (no page zoom).

## Phase 8b: Kiosk → POS queue (2026-11-10) ✅

**Why**: the kiosk (tablet, floor) and POS (computer, counter) are separate devices; a code alone is weak with several customers. The owner asked for named lists, a POS queue in send order, one click to a ready-to-bill sale, priority for whoever asked first, and the manual POS flow unchanged.

**Done**
- **Kiosk** (D-184, D-185): "Your details" (name and mobile, required, with a short notice) replaces the opt-in phone; a piece offered both ways asks "Rent or buy?" from the card heart, shows two buttons on the detail page and Rent / Buy chips in the drawer; the handoff says the list is already on the team's screen. Store v2 (`mode`, `customerName`; older sessions start empty).
- **POS queue** (D-186, D-188): "Kiosk lists" in the status bar with the waiting count (10 s refresh, new lists announced); F9 and the empty-state button open `KioskQueueDrawer`: numbered rows in send order, Next on the first, name, mobile, "Sent 14:56 · 4 min ago", photos, pieces, event date, "Another list from this number", "<piece>: <name> (#n) asked first"; Open and bill, Dismiss (confirm), a code field. `useOpenWishlist` (shared with the code loader and QR scans): asked-first confirm → hold the counter's sale after a confirm → claim → lines in the chosen modes, live prices, unavailable left out → customer by phone (attach, or "From the kiosk … Add as new customer" in the customer panel, opening quick add prefilled, D-190) → toast with what's left to do (dates, held sale) → navigate to `/pos` from other POS pages.
- **Contract**: `wishlistCreateSchema` (customerName, phone, items[].mode), `WishlistDTO` (customerName, phone, `dismissed`), `WishlistItem` (mode, `wantedEarlierBy`), `WishlistQueueEntry`; `api.wishlists.queue()` and `dismiss()` with live clients; `phoneKey` moved to `src/lib/customer-constants.ts`.
- **Dev shared store** (D-187): `src/lib/dev-wishlist-store.ts` + `src/app/api/dev/wishlists/{route, [code], [code]/claim, [code]/dismiss, [code]/order, reset}` (the project's first route handlers; 404 in live mode). Seeds: R4TD9P Aditi Rao (number on file), K7M2QX Ananya Iyer (new number, shares the veil with Aditi), EXP4RD expired, TKN8WS claimed. The localStorage mirror is gone. `allowedDevOrigins` from `DEV_ORIGINS` (D-189).
- **Docs**: DECISIONS D-184 to D-190 (D-167 phone and D-183 mirror superseded); api-contract §3.8, §4; screen-inventory P-02; schema-gaps Wishlist and §9; open-questions OQ-12.

**Verified**
- `tsc`, `eslint .`, every `check:` script and `next build` clean (the dev routes build as dynamic routes).
- **New `scripts/e2e/pos-queue.mjs`: 22/22**, kiosk tablets and POS terminals in separate browser contexts (own cookies and storage): two customers send; the status bar counts 4; the queue is Aditi → Ananya → Meghna → Zara with Next and "Ruby …: Meghna Nair (#3) asked first"; opening Meghna's list (after the Potli warning) fills 2 lines, the lehenga as a rental needing dates, ₹45,000 and ₹2,200, and attaches Meghna's customer record; a second terminal no longer sees it and gets "already opened this list" by code, and Zara's warning is gone; opening Zara's list asks to hold Meghna's sale, offers "Add as new customer", quick add is prefilled, the juttis bill in cash with ₹1,600 change; Dismiss takes Ananya's list off; scanning still works.
- `kiosk.mjs` **51/51** (chooser, drawer mode switch, required name and mobile, the POS loader shows name, phone, modes and note, idle reset); `pos.mjs` **51/51** (the queue, asked-first confirm, unavailable left out, new-customer card) with 0 console errors; `bookings.mjs` 43/43. The e2e scripts now ignore the browser's log of an expected 4xx API answer (e.g. 409 WISHLIST_CLAIMED).
- axe: mode chooser, drawer with errors, queue drawer, asked-first confirm: 0 violations. `/pos` lacks an `<h1>` (pre-existing).
- Not run: a real tablet against the laptop (`DEV_ORIGINS`), Lighthouse.

**Left / next phase must know**
- The backend must implement the queue and dismiss endpoints, server-time ordering and the asked-first computation (reference: `src/lib/dev-wishlist-store.ts`), an index on the phone key, audits `wishlist.claim` / `wishlist.dismiss`, and delete the dev routes.
- A claimed list doesn't return to the queue if staff clear the cart; reopen it by code (the loader shows it as claimed) or decide on an "unclaim" action.
- Name and mobile are personal data on a shared device: the drawer clears on idle and after sending; keep lists (and the phone) only for their TTL server-side.

## Phase 8c: Separate bills for sale and rental (2026-11-10) ✅

**Why.** The owner asked for a sale and a rental in one visit to be billed apart: the sale paid in full with its own bill and payment, the rental paid in full, part or not at all, with a bill only when money is taken. Choices (asked): one screen with two bills; a receipt per rental payment; separate number series; full rent by default; balance at pickup or return; unpaid rent taken from the deposit at return.

**What changed**
- Model (D-191, D-193): `Order.kind` + `Order.number`; a mixed checkout makes a sale order (TBV-…) and a rental order + booking (BK-…) in one transaction, both or neither, one Idempotency-Key. `bookingNumber` replaces `invoiceNumber` on BookingSummary/DTO, availability and calendar windows, extension conflicts (~15 screens renamed; booking columns now say "Booking"). `src/lib/doc-numbers.ts`, `issueNumber()` in the mock DB; prefixes `invoice.bookingPrefix` / `receiptPrefix` in Settings › Invoice (distinct).
- Receipts (D-192): `Receipt` records, `issueReceipt()` on checkout, pickup, return, extend and Add payment; `ReceiptDTO`, `BookingDetailResponse.receipts` / `receipt`, `PaymentDTO.receiptNumber`. None for refunds or deposit offsets. Search by RCP finds the booking.
- Checkout (D-194): `PaymentBlock` (tenders, cash change, split) per bill; sections "Sale bill" and "Rental booking" on mixed carts, single "Payment" otherwise (labels unchanged then); Rent now Full / Advance / Nothing now; blockers name their bill; button "Complete · sale ₹X · rental ₹Y / reserve rental". "Reserve without payment" checkbox removed.
- Confirmation: a card per bill (Sale invoice; Booking with Receipt or "Nothing paid yet · booking slip"), each with Print and Email; preview switcher; `orders.email(id, { receiptId? })`.
- Printouts: `src/components/print/{Documents,print,Receipts}.tsx`: SaleInvoice, RentalReceipt (this payment, then the booking today), BookingSlip; `printDocument()` renders into its own root and clears after printing; booking page "Receipts" list with Print and "Print booking slip"; pickup/return/extend/payment toasts offer "Print receipt RCP-…".
- Balance timing (D-195): `requireFullPaymentAtPickup` seeded off; `balanceDueWhen()`; pickup hint "Or leave some for the return"; Settings › Rental rules "Rent payments" group with the minimum advance (D-197).
- Return (D-196): unpaid rent counted with the fees (`ReturnQuote.rentDue`); offset and collection order rent → late → damage; "Rent still unpaid" row; "Collected now" whenever anything is owed, capped at owed.

**Verification.** typecheck, lint, build, all four check scripts (check:checkout adds mixed carts through the handler: two orders and numbers, replay, nothing-now without a receipt, short sale refused, advance below the minimum refused; check:bookings 342 checks incl. pickup receipt, replay, refund-only return without a receipt, Fatima's unpaid rent from the deposit). e2e: POS 65/65 (new mixed-cart section: advance, both bills, nothing now → booking slip), bookings 47/47 (BK numbers, pickup receipt, receipts list, unpaid rent at return), kiosk 51/51, queue 22/22, 0 console errors. axe clean on the mixed checkout, the confirmation, the return dialog and Settings; the booking page's only findings are disabled action buttons (pre-existing, exempt).

**Not done / notes.** The receipt shows the booking "today", not as at the receipt's time (a reprint after later charges shows the new balance). Deposit refunds have no voucher of their own. Seed bookings' receipts are generated per payment timestamp.

## Phase 9: Documents, emails and reports (2026-11-11) ✅

**Brief.** Print-ready invoice and receipt templates (A4 + 80 mm) and a print preview with Print / Download PDF / Email; email templates with desktop and mobile previews and a test send; reports with a date range and comparison (revenue by day/week/month, items and utilisation, top and bottom, balances and deposits, overdue and late fees, staff), CSV export; accessible charts; one shared, unit-tested totals function in `src/lib/money.ts`; configurable currency.

**What was built**
- Shared totals (D-198): `invoiceTotals()` + `allocate()` + `toMajorString()` in `src/lib/money.ts`. `priceCart()` takes its totals from it; the mock's `bookingMoney()` and `orderMoney()` now call it (every balance, the dashboard and the reports), with `src/lib/invoice.ts` mapping snapshots to priced lines (`saleLineAmounts`, `rentalLineAmounts`, `bookingFees`, `taxIncludedIn`). `npm test` runs `node:test` through tsx: 50 tests (money, invoice, reports, CSV, emails).
- Invoice (D-199): `InvoiceDocument` (`src/components/print/Invoice.tsx`) in A4 and 80 mm from one model (`saleInvoice`, `rentalInvoice`): store header with tax ID, number, date, status, billed to, served by, lines tagged Sale / Rental / Fee in words, rental dates and days, rate per rental or per day, deposit column, subtotal, discount, tax included or added, sales/rentals split on mixed bills, fees, total, paid, refunded, balance or "Paid in full", the deposit in its own box (due, received, refunded, kept for charges, held), payments with receipt numbers, rental agreement (terms version), refund policy, signature block. `src/styles/documents.css` (mm/pt, tokens only). `DocPreview` scales a true-size sheet to fit. `/admin/bookings/[id]/invoice` (+ loading, skeleton): paper switch in the URL, Print, Download PDF (live: `orders.invoiceUrl()`; mock: toast), Email (`EmailDocumentModal`, moved out of the POS confirmation, `document: 'invoice'`), warning when the order didn't load. `printDocument(node, { format })` sizes the 80 mm page. POS confirmation previews at true size with a per-terminal paper choice; `SaleInvoice` and `BookingSlip` use the template; `RentalReceipt` lost its placeholder footnote and prints the refund policy. Booking page: "Invoice: preview and print" replaces "Print booking slip".
- Emails (D-200): `src/lib/email/{theme,layout,templates,samples}.ts`: nine templates (booking confirmation, pickup reminder, return reminder, overdue notice, thank you + review, invoice, cancellation, staff invite, password reset), each `{ subject, preheader, html, text }`; responsive table layout, escaped values, token colours copied with a drift test. `/admin/settings/emails/[template]`: template chips, envelope, Designed / Plain text, 680 px and 375 px frames, Send a test (`api.emails.sendTest`, mock validates and queues). Settings › Emails shows how each is sent and edits `reviewUrl` (D-202); Settings › Invoice edits the refund policy (D-201).
- Reports (D-203 to D-205): `src/lib/reports.ts` (presets, comparison periods, grouping, change, utilisation), `src/lib/report-csv.ts`, `api.reports.{revenue,items,balances,overdue,staff,csv}` (+ `http.text`), mock in `src/services/mock/reports.ts`. `/admin/reports` rebuilt: Period (7 presets + custom dates modal), Compare with, five tabs (lazy panels, preloaded), URL state, Download CSV per tab. Each panel: a summary sentence (hidden h2), KPIs with Up/Down deltas, BarLists with values written out, DataTables with links to bookings and products. RevenueChart takes server-grouped rows and drops recharts' focusable layer.

**Edge cases and their visible state**
| Case | What happens |
|---|---|
| Rental with nothing received | Invoice prints as "Booking slip" with "Not a bill" (D-192) |
| Cancelled booking / void sale | Banner "Nothing further is due", balance row "Cancelled, nothing due" (0) |
| Overpaid booking | "Paid in full" plus "In credit" |
| Fees from the deposit | Deposit box "Kept for charges"; payment rows "Kept from deposit" / "Late fee (from deposit)" |
| Rental order fails to load | Invoice prints from the booking (balance right), warning "Discount and tax aren't shown" with retry |
| Tax mode changed after the sale | Old invoices read inclusive/exclusive from their own totals (`taxIncludedIn`) |
| Long booking on 80 mm | Page length follows the document (measured), one page |
| Offline on the invoice page | Email disabled with the reason; Print works |
| Balances tab | Period controls disabled with "as of today" |
| Previous period had zero | Delta says "New: nothing on …" instead of a percentage |
| Phone numbers in CSV | Kept as typed; other text starting with = + - @ gets a leading ' |
| No review link set | Thank-you email asks for a reply |

**Service functions the backend must replace**
| Function | Endpoint | Notes |
|---|---|---|
| `reports.revenue(query)` | `GET /api/reports/revenue` | adds `group`, `compare`, `preset`, `from/to`; `days` unchanged (dashboard) |
| `reports.items(query)` | `GET /api/reports/items` | definitions D-203; reference `itemRows()` |
| `reports.balances()` | `GET /api/reports/balances` | `summarizeBooking` rows; cancelled excluded |
| `reports.overdue(query)` | `GET /api/reports/overdue` | `lateFeeFor()` for the estimate; `lateFeeTotals()` |
| `reports.staff(query)` | `GET /api/reports/staff` | `staffRows()`; deposits and offsets excluded from taken in |
| `reports.csv(report, query)` | `GET /api/reports/[report]?format=csv` | build with `src/lib/report-csv.ts` |
| `orders.email(id, { document: 'invoice' })` | `POST /api/orders/[id]/email` | template `invoice` + PDF |
| `orders.invoiceUrl(id, { format, bookingId })` | `GET /api/orders/[id]/invoice` | headless Chrome on the preview page, `preferCSSPageSize` after `[data-print-ready]` |
| `emails.sendTest({ template, to })` | `POST /api/emails/test` | `renderEmail()` + samples, "[Test]" subject |
| (daily job) | scheduler | reminders per api-contract §3.10, `EmailLog` |

**Verification.** typecheck, lint, build, `npm test` 50/50, check:contrast, check:availability, check:checkout, check:bookings 342 (unchanged after the ledger moved to `invoiceTotals`). e2e: POS 65/65, bookings 47/47 (two assertions updated for the new wording), new `scripts/e2e/reports-docs.mjs` 36/36: both paper sizes print only the document on one page (page.pdf), the email stub, all nine emails fit 375 px with no sideways scroll, every report tab has a summary and downloads its CSV, Reports fits a phone, 0 console errors. axe (wcag2a/aa, 2.1, 2.2, best practice) clean on the invoice page (both papers), an email preview, all five report tabs, Settings › Invoice and › Emails. Kiosk and queue suites not re-run (nothing in their path changed).

**Not done / notes.** The PDF renderer and its host (OQ-30), the email provider wiring and the daily job are backend work. The invoice prints the current terms version (OrderDTO lacks `termsVersion`) and no tax rate name (not snapshotted): schema-gaps §11. Sale orders have no admin page of their own yet (P-04/P-05), so a sale invoice prints from the POS confirmation only. RentalReceipt is still Tailwind-styled inside the document frame rather than the invoice template. "Previous period" for month presets is the same number of days before, not the previous calendar month.

## Phase 9b: staff sales attribution (2026-11-11)

**Asked.** On the POS, when closing a customer, optionally record which staff member closed the sale (searchable dropdown); on Admin › Reports › Staff, show who the best closers are. Owner chose: unpicked orders are "Not assigned" (not the cashier), the pick clears after each sale, rank by value closed (D-207).

**Built.**
- `CheckoutInput.salesStaffId?` (`src/validators/booking.ts`); `OrderDTO.salesStaff?`; `MockOrder.salesStaffId?`; the mock checkout checks the user is active and stores it on both orders of a mixed cart.
- `GET /api/users/directory` → `api.users.directory()` (S/A, active users, id/name/role; D-208).
- `src/components/pos/SalesStaffField.tsx`: "Closed by (optional)" Combobox in the checkout body (`#pos-sales-staff`), signed-in user first as "(you)", Clear button, focus back to the scan field after a pick, Esc closes the list then returns to scan; loading, error (Try again) and offline states; never a checkout blocker. Cart store `salesStaff` (held carts keep it, `completeOrder` clears it, changes reset the idempotency key). `PosContext.staffId`.
- Confirmation shows "Closed by …"; the admin order drawer shows "Closed by …" or "not assigned".
- `closerStats()` + `byClosing` in `src/lib/reports.ts` (pure, tested). Mock staff report: closed orders / sales / rentals, value closed (checkout total via `orderValue()` in `mock/db.ts`), average, share of assigned value, previous value closed; totals with unassigned count and value; rows ranked by value closed.
- Staff tab: summary names the best closer and the unassigned orders; Sales closed KPIs (value, orders, average, not assigned) and Front desk KPIs; Top closers BarList (rank, value, orders split, average, change); full-width table with closing columns first, "Rang up" for orders handled. CSV gains the closing columns and a final "Not assigned" row.
- Seed: `seedClosers()` assigns closers by order index (no `rand()` calls, other seed data unchanged), 3 in 20 unassigned, the deactivated Divya on some older orders.

| Service function | Endpoint | Notes for the backend |
|---|---|---|
| `users.directory()` | `GET /api/users/directory` | `status: 'active'`, project `{ _id, name, role }`, sort by name |
| `orders.create(input)` | `POST /api/orders` | validate `salesStaffId` inside the transaction; store on each order created |
| `reports.staff(query)` | `GET /api/reports/staff` | reference `staffRows()` + `closerStats()`; index `{ salesStaffId, createdAt }` |

**Verification.** typecheck, lint, `npm test` 56/56 (closerStats: unassigned bucket, rounding, zero-value former staff, no shares without assigned value, tie broken by orders; staff CSV), check:checkout, check:bookings, check:availability. e2e: POS 73/73 (filter, only active staff, Esc twice, pick returns to scan, confirmation names the closer, cleared for the next sale), reports-docs 39/39 (best closer sentence, top closers list, CSV columns + Not assigned row), 0 console errors.

**Follow-up: checkout for two bills (D-209).** The right column was confusing with two slips: the sale amount three times, a combined total nobody pays, "₹0.00+", one long scroll with both payments, every blocker listed above the button, a tall customer card. Now: `src/components/pos/BillTabs.tsx` (two cards, status per bill, ←/→ keys); `CheckoutPanel` shows one bill's totals and payment (`hidden` panels keep ids and tender state), blockers carry `bill` + `short`, a fix switches tab with `flushSync` then focuses; footer = Taking now + "Next:" + "+N more"; `Button` gained `wrap` (label wraps, min height kept) for the two-line F4 label; POS customer card = name, mobile, email. e2e POS 81/81 (bill tabs, one panel visible, F4 switches to the rental terms, no measurements on the card), bookings 47/47, pos-queue 22/22 (one timing flake on the first run: dismiss, not checkout).

**Not done / notes.** No commission rules (not asked). A mixed cart counts as two closed orders, like "Orders handled". The invoice's "Served by" still prints the cashier.

## Phase 10: Release quality and backend handoff (2026-11-14) ✅

Brief: raise the frontend to release quality (state audit, accessibility, motion, responsive, performance, consistency, error pages, tests) and write the exact handoff for connecting the backend. Checklists: `docs/qa/` (README links all six); handoff: `docs/handoff/backend-integration.md`. Decisions D-214–D-227.

**Test stack (D-226).** `@playwright/test` 1.65 + `@axe-core/playwright` (dev): `playwright.config.ts` builds and starts a production server on :3100 (or `E2E_BASE`), projects `flows` (`npm run e2e`), `audit` (`npm run audit`), `perf` (`PERF=1`, `npm run perf`). `e2e/support.ts`: route catalogue (`ROUTES`, every routed screen with its role and a ready selector), sign-in by mock cookie, `tabTo` (keyboard reachability), `moveDay`, `scan` (CDP `Input.dispatchKeyEvent` with fixed 5 ms timestamps: Playwright's own typing stretched gaps under load and split a code once). Component tests on the existing `node:test` runner: `@happy-dom/global-registrator` + `@testing-library/react` (`src/test/dom.ts`, `keyAt()` sets `event.timeStamp`); `npm test` now also picks up `*.test.tsx`.

**New tests.** `src/lib/day.test.ts` (16), `src/services/mock/availability.test.ts` (16), `src/components/ui/DateRangePicker.test.tsx` (10), `src/hooks/useScanCapture.test.tsx` (16). Playwright: `e2e/flows/{rental-checkout,return,add-product}.spec.ts` (7, keyboard only, incl. lost race, late return, missing fields, duplicate barcode); `e2e/audit/{a11y,states,motion,responsive,screen-reader}.spec.ts` (302); `e2e/perf/frames.spec.ts` (2).

**Scanner hook.** `src/hooks/useScanCapture.ts`: `createScanBurst()` (pure burst detector, `SCAN_GAP_MS`/`SCAN_MIN_LENGTH` moved here) + `useScanCapture(onScan)` (page-wide capture, `useEffectEvent`). `ScanField` and the confirmation screen use it instead of their two copies.

**State audit** (`docs/qa/state-audit.md`): 44 screens × L/E/X/O/403/C, each with evidence. Fixed: store-settings failure hung the bookings calendar and the availability tab (`StoreProvider.error` + `StoreSettingsError`); New product stuck on "Loading categories…" (error banner + Try again, `aria-busy` select); 403 buttons overflowed the card (stacked, home is a `ButtonLink`); kiosk catalogue silent when offline (calm offline line); booking dialogs kept Confirm live offline (`OFFLINE_REASON`, `ConfirmDialog confirmDisabledReason`); mock login signed in while offline (D-223); API 401 had no reaction (D-225); two clear buttons in search fields. `EmptyState` carries `data-state="empty|error"`.

**Error pages (D-214).** `SystemPage` (`components/shells`), `not-found.tsx` (h1, ButtonLink), `error.tsx` (offline-aware), `global-error.tsx`, `/offline`, `/maintenance`, `ReloadButton`; `MAINTENANCE_MODE=1` → proxy rewrites every page to `/maintenance` with 503 + Retry-After; proxy matcher widened to every page.

**Accessibility** (`docs/qa/accessibility.md`): axe on 37 routes, 0 serious/critical before and after; moderate fixed: card titles `h3` → `h2` (`CardHeader`), register `h1` (sr-only), 404 `h1`. Exception: kiosk `meta-viewport` (D-180, D-222). Keyboard-only flows pass; screen-reader checks on login and POS (names, landmarks, focus after errors, live-region text). Manual VoiceOver/NVDA pass still to do.

**Motion** (`docs/qa/motion-audit.md`, D-221): limits from `motion.ts` (motion-system.md missing). Fixed: stagger cascade capped at 8 items (D-217); handoff check-mark drawn at once under reduce-motion; entrance animation skipped on a full page load (`useEntrance`, D-218); closing dialogs no longer swallow keys (`isDialogOpen()`, D-220). Frames at 4× CPU: kiosk scroll and POS cart p95 16.8 ms; scan → line median 316 ms incl. mock latency.

**Responsive** (`docs/qa/responsive.md`): 83 screen × size checks incl. a "bars fit" check. Fixed: DataTable cells one line (`wrap` opt-in, D-219); POS top bar at 1024 px hid Customers and the footer cut "All shortcuts" (wordmark and Held carts label from 1280 px, tighter spacing below).

**Performance** (`docs/qa/performance.md`): Lighthouse admin dashboard 96, inventory 100; kiosk catalogue 100 on a store-Wi-Fi tablet profile, 84/77 on Lighthouse's slow-4G model (exception until page 1 is server-rendered in live mode, D-227). Dashboard CLS 0.142 → 0.061 (`RoleGate optimistic`, D-224). Zod off the kiosk and the register's first load in live mode (`src/lib/kiosk-constants.ts`, background-loaded checkout schema, D-215). No `<img>` left. No unused dependencies. `scripts/lighthouse.mjs` (real cookies via Playwright + Lighthouse `--port`), `scripts/bundle-sizes.mjs` (cold-load JS per route, split app / mock / zod).

**Consistency** (`docs/qa/consistency.md`): held-cart times in the store timezone; straight apostrophes; navigation as links; one clear button; heading levels.

**Handoff.** `docs/handoff/backend-integration.md`: switches, rules, every service function (endpoint, auth, request schema, response type, errors, screens), NextAuth mapping (session shape, role claim, proxy `getToken`), checkout transaction steps (per-product lock counter `availabilityRev`, re-check inside the transaction, counters, idempotency), uploads (public product photos + `remotePatterns`; private booking photos and ID proofs with signed URLs), the 8-step integration order with checks. `NEXT_PUBLIC_API_LIVE` makes those steps possible (D-216).

**Verification.** typecheck, lint, build; `npm test` 114/114; check:contrast, check:availability, check:checkout, check:bookings; Playwright 309/309 (flows 7, audit 302), green on the last five full runs; perf 2/2; Lighthouse admin 96/100, kiosk 100 on store Wi-Fi.

**Not done / notes.** Manual screen-reader pass (needs a person and real AT). Kiosk Lighthouse on slow 4G needs server-rendered page 1 (live). `motion-system.md` still missing: re-run `npm run audit` when it lands. The older puppeteer scripts in `scripts/e2e` were not re-run this phase; the Playwright suite supersedes them for the core flows. Recommendation for the backend: lock checkout per product with a dedicated counter, not the edit `version` (handoff §5).

## Phase B-pre: backend contract (2026-11-17) ✅

Brief: map the finished frontend to a complete backend contract before writing backend code; documents only. Stack from the project context: Auth.js v5 + `@node-rs/argon2`, MongoDB Atlas/Mongoose, Zod, Resend, object storage, `apiRoute()` + `requirePageAuth()`. The B0–B8 briefs weren't provided, so the split was proposed and recorded (D-228).

**Owner answers.** B0–B8 split proposed by Claude. MFA, step-up and session list specified in B1/B2 with the missing screens listed as gaps. `docs/backend/` becomes canonical (D-229). Hosting Vercel (D-236). Storage AWS S3 (D-237). MFA required for Admin, optional for Staff (D-231). PDF engine `@react-pdf/renderer` instead of Puppeteer, after comparing Puppeteer, PDFKit, hosted HTML→PDF APIs and no server PDFs (D-239).

**Written.**
- `docs/backend/frontend-inventory.md`: 78 functions (69 service + 9 auth) with live call file:line, mock line, op, types, permission, phase and screens; non-`http` transports; client stores and whether each persists server-side; shared types; cache prefixes; audit of existing backend code.
- `docs/backend/api-contract.md`:
  - conventions, the `apiRoute` option and step order, `requirePageAuth`, the server-only boundary and the presigned upload flow;
  - the error table: every code with status, details and current UI handling, plus the new codes `MFA_REQUIRED`, `MFA_INVALID`, `MFA_ENROLLMENT_REQUIRED`, `STEP_UP_REQUIRED`, `UPLOAD_INVALID`, `IDEMPOTENCY_KEY_REUSED`, `REQUEST_IN_PROGRESS`, `PAYLOAD_TOO_LARGE` and `SERVICE_UNAVAILABLE`;
  - endpoints by phase B0–B8, the auth-flow checklist and 19 differences with decisions.
- `docs/backend/permissions.md`: 56 permission strings, the role matrix (admin, staff, device, public, cron), handler-level rules, the screen → `requirePageAuth` table for all 37 routes plus the planned ones, the MFA and step-up policy, audited actions, and endpoint → permission.
- `docs/backend/data-model.md`: 19 collections with fields, indexes, TTLs, relationships, encryption/hashing/redaction, the env list and the reconciliation table.
- `docs/backend/booking-state-machine.md`: T1–T7a with permission, step-up, idempotency, guard (TX+L lock vs conditional update), availability effect, money and audit; order and wishlist states; invariants 1–7; E1–E27 mapped to phases.
- `docs/backend/gaps.md`: G-01–G-14 (backend with no UI), G-20–G-24 (UI with no backend), frontend follow-ups.
- `docs/backend/open-questions.md`: decided and default answers for currency, tax, payment methods, hosting, storage, PDF, email domain, auth, hashing, cron, rate limits, region and PII.

**Findings.**
- No backend code exists: no models, no shared server libs, no handlers except `/api/dev/wishlists*`, auth stubs only, no backend packages.
- The UI has no MFA step, enrolment, step-up modal, session list, kiosk pairing, devices page or `DEVICE_REVOKED` handling.
- Vercel's 4.5 MB request cap is below the 5 MB uploads, so uploads must go direct to S3 (D-238).
- `INVITE_USED` and the session `email` were missing from the old contract.
- The CSV path doesn't fire the 401 event and ignores `Content-Disposition`.
- Cache-invalidation gaps: a dead `calendar` prefix; checkout only invalidates `pos:`.

**Decisions.** D-228 to D-243. D-24 superseded.

**Other doc changes.** Banners on `docs/01-analysis/{api-contract,booking-state-machine,schema-gaps,open-questions}.md` and `docs/handoff/backend-integration.md` point to their `docs/backend/` successors. CLAUDE.md read-table and stack line updated. PROGRESS.md has the backend phase table.

**Verification.** A coverage script checked that every live endpoint in `src/services/*.ts`, plus the auth routes, appears in `docs/backend/api-contract.md` with a phase and in `permissions.md`; that every `ApiErrorCode` and `AuthErrorCode` is in the error table; and that every page route is in the permissions screen table. `git status`: only `docs/` and `CLAUDE.md` changed.

**Next (B0).** Install nothing from B1 yet. Write the models, move the shared libs, `apiRoute` + tests, env schema, seed and `/api/health`. Owner to confirm the Proposed decisions D-230, D-232–D-235, D-238, D-240–D-243.

## Phase B0: Backend foundation (2026-11-17) ✅

Brief: phase B0 of D-228 (no separate brief; scope from `docs/PROGRESS.md` "Backend phases" and `docs/backend/`). No screen goes live; mock mode is unchanged.

**Dependencies.** `mongoose` 9.12.2, `server-only`, `@node-rs/argon2` 2.2.2 (installed in B0 for the crypto helper and the seed), dev `mongodb-memory-server` 11.3.0.

**Server (`src/server/*`, all `import 'server-only'`).**
- `api-route.ts` `apiRoute({ permission, auth, body, query, params, idempotent, stepUp, rateLimit, maxBodyBytes }, handler)`. It runs, in order:
  1. request id (`x-vercel-id` or UUID) and maintenance 503;
  2. same-origin check on non-GET (Origin, else Referer; cron exempt);
  3. body ≤ 100 KB (413);
  4. `connectDb`;
  5. auth kind: session / device / session_or_device / public / cron (Bearer `CRON_SECRET`, constant-time);
  6. Admin-without-TOTP gate;
  7. permission;
  8. Zod params, query and body (unknown keys stripped);
  9. Mongo rate limit by ip, user, device or email;
  10. step-up (10 min);
  11. idempotency (replay with `idempotent-replayed: true`);
  12. the handler, which returns data, `json()`, `noContent()` or a Response;
  13. the error envelope (ApiFailure, ZodError, EnvError or DB down → 503, else 500 with `requestId` and no stack);
  14. `cache-control: no-store`, `retry-after` on 429/503, and one JSON log line per request (silent under `NODE_ENV=test`).
- `permissions.ts`: 56 permissions with an admin / staff / device / cron / anonymous matrix, `MFA_EXEMPT`, `STEP_UP_WINDOW_MS`.
- `actor.ts`: actor types.
- `session.ts`: `setSessionResolver()` (B1 plugs Auth.js in), `resolveDevice()` (hashed `tbv_device`, `lastSeenAt` throttled to 5 min).
- `page-auth.ts`: `requirePageAuth()` and `requireDeviceOrAdmin()`, inert until live (D-246).
- `env.ts`: Zod env schema, production-required secrets, names-only errors (D-247).
- `db.ts`: cached connection, `pingDb`, `withTransaction` (`connection.transaction`).
- `errors.ts`: `ApiFailure` + the status table for every code in api-contract §2.
- `audit.ts`: `writeAudit` with deep redaction.
- `counters.ts`: `nextSeq`, `currentSeq`, `claimOnce`.
- `rate-limit.ts`: `hit`, `peek`, `clear`, `enforce`.
- `idempotency.ts`: begin, complete or abandon, a stable body hash, 60 s takeover (D-248).
- `crypto.ts`: argon2id, sha256, pepper HMAC, random tokens and digits, `safeEqual`, AES-256-GCM `k1:`.

**Models (`src/models/*`, 19).** User, AuthSession, KioskDevice, StoreSettings, Category, Product, Customer, Order, Booking, Payment, Receipt, ReturnRecord, Counter, Wishlist, IdempotencyRecord, RateLimit, Upload, AuditLog, EmailLog.
- Integer money and UTC-midnight day validators.
- Append-only hooks on Payment, Receipt, ReturnRecord and AuditLog.
- The overlap compound index on `bookings`, and TTL indexes per data-model §3.
- Enums come from `src/lib/constants.ts`, which now adds `STORED_BOOKING_STATUSES`, `ORDER_*`, `ALL_PAYMENT_KINDS` and `WISHLIST_STATUSES`, each `satisfies` the DTO types.

**Shared logic.**
- `src/lib/day.ts` moved to `dates.ts` (+ `dayToDate`, `dateToDay`); `booking-status.ts` moved to `constants.ts`; `services/mock/availability.ts` moved to `lib/availability.ts`.
- The old paths re-export, so no importer changed.
- The mocks and the server share `checkCart` and friends.

**Frontend touches (no screen change).**
- The `ApiErrorCode` union gains the contract's new codes.
- `services/health.ts` added; `config.anyLive` added.
- `useOnline()` polls `/api/health` only when a service is live (D-249).

**Tooling.**
- `npm run test:server` (`*.server-test.ts`, `--conditions=react-server`, in-memory replica set, D-245).
- `npm run db:seed [-- --reset]` (fixtures → Mongo with the same ids; hashed seed password and kiosk PIN; refuses production and non-empty DBs).
- `npm run db:indexes [-- --dry-run]`.
- `.env.example`.
- ESLint: `@/server` banned in client code, and `@/models` and `@/server` banned in lib, validators, services and stores.
- CI runs `npm test` and `test:server`.

**Findings.**
- The seed holds customers sharing a phone number, so the `phoneKey` unique index failed. It is now non-unique (D-244); the handlers refuse new duplicates.
- `spawnSync` from the process hosting `mongodb-memory-server` deadlocks mongod's output pipe (test harness only; use async spawn).

**Verification.**
- typecheck and lint clean; build OK (`/api/health` route).
- `npm test` 117/117 (+3 E18 store-day tests).
- `test:server` 61/61:
  - 34 route rules;
  - 19 data-layer rules;
  - 8 guards: every `route.ts` uses `apiRoute` with a permission, plus the matrix.
- check:contrast, availability, checkout and bookings all green.
- Seed on a replica set: first run OK, second refused, `--reset` OK; index dry run shows no diff.
- Production build smoke test: `/api/health` 200 with DB and secrets; 503 + EnvError log naming variables when secrets are missing.

**Not done / next (B1).** No session resolver yet (every session route answers 401). `requirePageAuth` is not wired into layouts. Seed admins have no TOTP. AUTH_SECRET and SETUP_TOKEN are not yet in `PRODUCTION_REQUIRED`. The Playwright suite was not re-run (no UI change beyond `useOnline`, which behaves as before in mock mode).

### B0 review against the owner's B0 prompt (2026-11-17)
The owner then shared the real phase list (D-250) and the B0 prompt: core models, validators and the availability query. Each file in that prompt already existed from the D-228 B0, so it was reviewed against the prompt and its gaps fixed (working rules).

**Added:**
- **constants:** `ITEM_TYPES`, `PRODUCT_CATEGORIES` (starter values), `PAYMENT_STATUSES`, `DEFAULT_BUFFER_DAYS`.
- **dates:** `toUTCDay`, `computeBlockWindow`, `rangesOverlap`, a Date overload of `addDays`.
- **Product:** barcode defaults to the SKU; `isPrimary` images; a price above zero for each mode; `usableQty` ≤ stock.
- **Customer:** `address`; `phoneKey` derived in the model; an empty email is dropped.
- **Booking:** a pre-validate hook that derives windows and totals, plus `lines.returnedOn`, `completedOn`, `rentalTotal`, `depositTotal`, and indexes `status + lines.blockedUntil` and `createdAt` (D-253).
- **Availability:** `getAvailability()` in `src/server/availability.ts` (D-252).
- **Validators:** strict cart and availability lines, real-day `DateOnly`, normalised phone, `address`, price > 0 (D-254).
- **Seed:** passes the return and completion days and warns if a derived window differs from the fixture (none do).

**Kept from the contract (D-251):** field names, the Category collection, non-unique phone and email, the measurement fields, separate bills and their number series, per-line deposits.

**Tests added:**
- `src/lib/dates.test.ts` (+12): window, overlap with the Jan 5 + 2 edge, leap and month edges, `toUTCDay`.
- `src/validators/b0.test.ts` (10).
- `src/server/b0-models.server-test.ts` (20): hook derivation for return, lost, late, early and complete; snapshots kept on extend; product and customer hooks; `getAvailability` with the buffer edge, the request buffer, blocking statuses, `$elemMatch` same-line, qty sums, the conservative sum, `excludeBookingId`, overdue (D-89), the store default buffer, and 404.
- Two infra tests updated to the new hooks.

**Verification:** typecheck, lint and build pass; `npm test` 139/139; `test:server` 81/81; all four check scripts green; Playwright flows 7/7 and audit 302/302.

**Frontend hook-up:** nothing to switch. B0 exposes no endpoints, and every non-public route needs B1 sessions. All screens remain on mocks.

**Docs:**
- api-contract §3 regrouped into the owner's phases: 99 rows, plus notes for security headers (B1), encryption (B4) and B8.
- PROGRESS table rewritten.
- Inventory, gaps, state machine, data model (§5 prompt-vs-contract table) and open questions renumbered.
- D-228 superseded; D-241 superseded for customer data.

## Phase B1: Security core (2026-11-17) ✅

Owner's B1 prompt: configuration, database, users, server-side sessions, login, roles, CSRF, rate limits, audit log, security headers, first-admin setup. Write-up: `docs/backend/security.md`. Decisions D-255–D-268.

**Reviewed against the prompt (B0 groundwork kept, gaps fixed):**
- `src/server/env.ts`:
  - adds `APP_URL` (origin; https in production) and `TRUST_PROXY`;
  - `SETUP_TOKEN` 32+;
  - `AUTH_URL` dropped;
  - production now also requires `APP_URL` and `AUTH_SECRET`.
- `src/instrumentation.ts` logs env problems at startup (names only; skipped for mock-only builds).
- `src/server/db.ts`: `w: 'majority'`, `retryWrites`.
- `src/server/crypto.ts`:
  - `safeEqual` is constant time for any length;
  - AES-256-GCM `v1.iv.tag.ct` with AAD context;
  - HKDF subkeys;
  - `blindIndex`.
- `src/server/password.ts` (new): argon2id over NFKC, `needsRehash`, `burnPasswordCheck`.
- `src/validators/password.ts`: NIST policy (length + blocklist + no email name; case and digit/symbol rules removed). The strength meter rewards length. The design-system specimen is now "weak". The mock setup code is 32+ characters.
- `src/server/rate-limit.ts`: retries once on the duplicate-key race.
- Permissions moved to client-safe `src/lib/auth/permissions.ts` (deny by default); `src/server/permissions.ts` re-exports.
- `src/server/policy.ts` (new): session, idle, throttle and lockout numbers; `ADMIN_MFA_PAGE_GATE`.
- Models:
  - User: `select: false` secrets, `strict: 'throw'`, toJSON strip, `failedLoginCount`, `lockedUntil`, `passwordChangedAt`, `lastLoginIpHash`;
  - AuthSession: `tokenHash` unique, `sessionVersion`, `revokedReason`, ObjectId `_id`;
  - AuditLog: `outcome`, `actorRole`, `ipHash`, `userAgent`, `meta`, optional `entityId`, `anonymous` actor;
  - SystemFlag (new);
  - append-only hooks also cover document `updateOne/deleteOne` and `bulkWrite`.
- `src/server/audit.ts`:
  - `critical` option (transaction or critical writes fail the request; others are logged);
  - secret-word key scrubbing;
  - hashed IP and user agent.
- `src/server/api-route.ts`:
  - CSRF: `Origin` = `APP_URL`, `Sec-Fetch-Site` same-origin, no Referer;
  - JSON content type (415) and a prototype-safe parse;
  - Mongoose `ValidationError`/`CastError` → 400, duplicate key → `409 CONFLICT`;
  - `ctx.ip`, `ctx.userAgent`, `ctx.audit(entry, { session, critical })`;
  - 403s audited as `access.denied`.
- `src/server/request.ts` (new): `getClientIp` (`TRUST_PROXY`), `getUserAgent` (300 characters).

**Auth.js:**
- `src/auth.config.ts` (edge-safe: JWT 8 h, `__Host-tbv.session`, minimal token, session without `sid`);
- `src/auth.ts` (Credentials provider, `events.signOut`, `signInWithPassword`/`signOutSession` driving `@auth/core` `Auth()`);
- `src/server/login.ts` (`authorizeCredentials`, steps a–g);
- `src/types/next-auth.d.ts`.

**Guard:**
- `src/server/guard.ts`: `getAuthContext`, `revokeSession*`, `requireAuth`, `userProfile`. It is the default session resolver in `session.ts`.
- `src/server/page-auth.ts`: permission arrays, `next` from the proxy's `x-tbv-path`, React `cache()` per request.
- Wired into the `(admin)`/`(pos)` layouts and 18 pages: dashboard, inventory ×5, staff, settings ×2, reports, bookings ×3, customers ×2, POS register, orders, calendar. The POS bookings and customers pages re-export the admin ones.

**Routes:** `POST /api/auth/login`, `GET /api/auth/session` (204 when signed out, no activity), `POST /api/auth/signout` (public), `GET /api/setup/status`, `POST /api/setup` (transaction with the `bootstrap` flag, 5/hour), `GET /api/me`. Setup logic lives in `src/server/setup.ts`; the lint rule keeps routes off models.

**Proxy and headers:**
- `src/proxy.ts`: live-mode routing from the decrypted cookie, a nonce CSP on request and response, the path header. It does not bounce `/login?reason=session-expired`, which fixes a redirect loop found in the live run.
- `next.config.ts`: `poweredByHeader: false`, `serverExternalPackages`, HSTS/nosniff/DENY/Referrer/COOP/Permissions-Policy.
- The root layout is `force-dynamic`.

**Frontend hook-up:**
- `src/lib/auth/live.ts` implements `AuthClient`:
  - `getSession` keeps the last session on a NETWORK error;
  - `setup` posts, then signs in;
  - invite and reset functions answer "not switched on yet" until B2.
- The screens are unchanged.
- **Still on mocks:** all data services (products, categories, customers, orders, bookings, availability, dashboard, reports, emails, settings, users, kiosk, wishlists) and the invite, forgot and reset flows.

**Tests:**
- `src/server/b1-security.server-test.ts` (30) covers:
  - same response and similar timing (median ratio within 2×) for an unknown email and a wrong password;
  - invited and deactivated accounts;
  - the 6th attempt;
  - 30 per IP;
  - the 10-failure lock with the clock injected;
  - lock → 429 through the route;
  - rehash, NFKC;
  - the cookie's contents and `sha256(sid)`;
  - the role from the database;
  - deactivated, `sessionVersion`, sign-out, revoked, idle (Staff 60, Admin 30) and expired sessions;
  - the poll not touching `lastSeenAt`, and the once-a-minute throttle;
  - staff 403 + `access.denied`;
  - cross-origin, no Origin, `Sec-Fetch-Site`, production `APP_URL`;
  - 415, `__proto__`;
  - 11 append-only paths, scrubbing, no raw IPs;
  - User `select`/strict;
  - parallel setup (5 at once → 1), wrong token, no token, rollback, 5/hour.
- `api-route.server-test.ts`: Referer no longer accepted; XFF only with `TRUST_PROXY`.
- `infra.server-test.ts`: the new crypto format, AAD, blind index, `safeEqual`.
- `src/validators/password.test.ts` (4): policy, email name, strength, deny-by-default `can()`.

**Verification:**
- typecheck, lint and build (mock) pass;
- `npm test` 143/143;
- `test:server` 119/119 (30 in the B1 file, 6 route-file checks for the new routes, 2 more in the B0 files);
- Playwright flows 7/7 and audit 302/302 on a production build with the CSP;
- live run: a production build with `NEXT_PUBLIC_API_LIVE=auth` behind a local TLS proxy (`APP_URL=https://localhost:3443`) on an in-memory replica set with the seed. Signed out → login with `next`; nonce CSP; API headers; wrong password → generic error; staff → `/pos` with the `__Host-` HttpOnly Secure Lax cookie; `/api/me`; staff on `/admin/reports` → `/unauthorized`, `/admin/bookings` allowed; revoke in the database → next page `/login?reason=session-expired` and API 401; admin sign-in; settings page; sign-out 204 and AuthSession revoked; cross-origin login 403; setup status false and the setup screen says already set up; audit rows present with no passwords or emails; 0 CSP console errors.

**For the next phase:** see PROGRESS "For B2" and security.md §16.

## Phase B2: Invites, reset, admin 2FA, devices, settings (2026-11-17) ✅

Owner's B2 prompt: account security and admin control over staff and store settings; Admin two-factor before go-live. Write-up: `docs/backend/security.md` §17–§23. Decisions D-269–D-280.

**Server (new):**
- `src/server/totp.ts`: RFC 6238 (base32, `totpCode`, `matchTotp` ±1 step newer than the last used, `otpauthUrl`).
- `src/server/mfa.ts`: secret sealing (`user:<id>:mfa`, pending context), `consumeTotp` (conditional `lastUsedStep` update), recovery codes (`xxxxx-xxxxx`, `pepperHash`, `$pull` on use), `verifySecondFactor`.
- `src/server/breached.ts`: HIBP range API, `Add-Padding`, 3 s timeout, fail open; `setPwnedFetch` for tests (tests never hit the network).
- `src/server/email.ts`: Resend REST transport, sender `no-reply@EMAIL_FROM_DOMAIN`, `EmailLog` with hashed recipient, never throws; `afterResponse()` (Next `after()`, inline outside Next); `setEmailTransport` for tests.
- `src/server/settings.ts`: `SETTINGS_DEFAULTS`, merge on read (empty arrays never replace defaults: setup's upsert stores `paymentMethods: []`, caught by a test), 30 s cached getter, `settingsDto`/`publicSettingsDto`/`posSettingsDto`, `updateStoreSettings` (version, merged re-validation, currency lock, invoice minimum from the `invoice:<year>` counter, terms version, PIN hash, transaction + audit).
- `src/server/users.ts`: `userDto` (+ `mfaEnrolled`, `lockedUntil`), list/directory, links (`issueLink`, `resolveLink`, `maskEmail`), invite, update (self rule, invited→active refused, `lock:admins` counter row against the last-admin race, `sessionVersion` bump), send/revoke link, MFA reset, unlock, sign-out everywhere.
- `src/server/account.ts`: link info/accept (single conditional update; reset revokes every session, clears lock and throttle, emails a notice), forgot password, MFA status/enrol/verify/regenerate/disable, step-up (`AuthSession.stepUpAt`), password change (one transaction keeps this session), devices list/revoke/revoke-others.
- Changed: `login.ts` (step g: `MfaRequired`/`MfaInvalid`, wrong codes count toward the lock, `mfaRequired` returned), `auth.ts` (passes `mfaCode`), login route (maps the two codes), `guard.ts` (`stepUpAt`, `mfaRequired` from settings), `actor.ts`, `api-route.ts` (gate uses `mfaRequired`), `page-auth.ts` (gate on, any `mfaRequired`), `policy.ts` (`ADMIN_MFA_PAGE_GATE = true`, `RESET_TOKEN_TTL_MS`, `RESET_EMAIL_LIMIT`), `permissions.ts` (`STEP_UP_WINDOW_MS` 5 min), `session-dto.ts` (`mfaRequired`), `setup.ts` (breach check), `env.ts` (`RESEND_API_KEY`, `EMAIL_FROM_DOMAIN` required in production).
- Models: `User.mfa.lastUsedStep`, `AuthSession.stepUpAt`, `StoreSettings.updatedBy`. Validators: `loginSchema.mfaCode`, `secondFactorCode`, `acceptTokenSchema`, `tokenPurposeQuerySchema`, `mfaCodeSchema`, `stepUpSchema`, `changePasswordSchema`, `userListQuerySchema`, `securitySettingsSchema`, bounded `wishlistTtlHours`/`inviteExpiryHours`/`staffMaxDiscountPercent` on PATCH.

**Routes (22 files):** `GET /api/invites/[token]`, `POST /api/invites/[token]/accept`, `POST /api/password-reset`, `GET /api/settings/public`, `GET /api/settings/pos`, `GET/PATCH /api/settings`, `GET/DELETE /api/auth/mfa`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/enroll/verify`, `POST /api/auth/mfa/recovery-codes`, `POST /api/auth/step-up`, `POST /api/auth/password/change`, `GET /api/me/sessions`, `DELETE /api/me/sessions/[sid]`, `POST /api/me/sessions/revoke-others`, `GET/POST /api/users`, `GET /api/users/directory`, `PATCH /api/users/[id]`, `POST/DELETE /api/users/[id]/invite`, `POST /api/users/[id]/mfa/reset`, `POST /api/users/[id]/unlock`, `POST /api/users/[id]/sign-out`.

**Frontend:**
- `src/lib/auth/live.ts`: `getToken`, `acceptInvite` (then signs in with the returned email), `requestReset`, `resetPassword`; `signIn` sends `mfaCode`; codes `MFA_REQUIRED`, `MFA_INVALID`; `SessionUser.mfaEnrolled/mfaRequired`.
- `LoginForm`: code step (authenticator or recovery code, back, lock countdown), routes an un-enrolled `mfaRequired` user to `/account/security?enroll=1`.
- `src/services/http.ts`: step-up handler + one retry; `tbv:mfa-enrollment` event (SessionProvider routes). `src/services/account.ts` + mock (`api.account`, live with `auth`). Users service: `unlock`, `signOutEverywhere`, `resetMfa` (+ mock).
- `StepUpDialog` (both shells), `AccountShell`, `(account)` route group: `/account/security` page, `loading.tsx`, `AccountSecurity` (two-step card: set up with QR + key, verify, recovery codes with copy/download/confirm, new codes, turn off; password card; devices card). Proxy requires a session on `/account`. Account menus: "Sign-in and security".
- Staff (AD-06): lock badge, "Two-step sign-in not set up" for admins, menu items Unlock sign-in / Sign out everywhere / Reset two-step sign-in, copy fixes (30-minute links, sessions end on the next action). Settings: Security tab (`requireStaffMfa`). Forgot/reset copy: 30 minutes. Email templates: `password-changed` (10th, previewable).
- `next.config.ts`: optional `NEXT_DIST_DIR` (D-280). `e2e/support.ts`: `/account/security` as Admin and Staff in the audits.

**Verification:**
- typecheck, lint, build clean.
- `npm test` 145/145 (+ `user-agent.test.ts`); `npm run test:server` 172/172: `b2-account.server-test.ts` 27 tests, `totp.server-test.ts` 4, routes guard +22. Two B1 tests updated for intended changes (session user gains `mfaRequired`; production test sets the two new email variables).
- Playwright: flows 7/7, audit 302/302 (before the new routes were listed), then the new page 11/11 (a11y, states, responsive, motion, screen reader; Admin and Staff).
- Live walk-through: in-memory replica set, `npm run db:seed`, `next dev` with `NEXT_PUBLIC_API_LIVE=auth,users,settings` in `.next/b2-walkthrough` (the owner's dev server kept running), Playwright script: admin without MFA → enrolment banner; `/admin/staff` redirects to enrolment; set up with QR/key and a computed TOTP; 10 recovery codes; continue → `/admin`; live staff list; role change → step-up dialog → password + next code → saved via retry; invite → link; settings save (no second prompt within 5 min); Security tab; devices list; invite page shows `ka••••••••@…`; accept → `/pos`; reuse from a fresh browser → "already used"; sign out, sign in with a recovery code; the same code refused; forgot password for an unknown email → same "Check your email". Console: only the two expected 401 responses.

**Mocks remaining:** dashboard, products, categories, customers, bookings, orders, availability, reports, emails, kiosk, wishlists (and the `/api/dev/wishlists*` store).

## Phase B3: Inventory, uploads, barcode (2026-11-17) ✅

Owner's B3 prompt: inventory endpoints, safe image uploads, barcode lookups. Contract: `docs/backend/api-contract.md` §3 B3 (+ the two availability reads moved from B5). Decisions D-281–D-290.

**Server (new):**
- `src/server/products.ts`: `productDto` (cost only with `products:read_cost`), `listProducts` (literal case-insensitive search on name/SKU/barcode, category/mode/status/size/colour, `ids`, free-for-dates via `freeForDates`, by name with an `en` strength-2 collation), `getProduct`, `productByBarcode`, `productFacets`, `productLabels`, `createProduct`, `updateProduct` (transaction: version check, uniqueness, category lock, photo resolution, `productStateSchema`, `PRODUCTS_HAVE_BOOKINGS`, `STOCK_BELOW_BOOKED`, `availabilityRev`, audits), `bulkProducts`, `deleteProduct` (archive / hard), `isOutOfServiceOnly`.
- `src/server/categories.ts`: list with non-archived counts, create/update (case-insensitive duplicates, 11000 mapped), delete (`CATEGORY_IN_USE` counts archived too); audited in the transaction.
- `src/server/product-availability.ts`: `loadBlockingBookings` (blocking lines that reach `from`, or overdue and still out; returned lines inside a picked-up booking count as returned), `productAvailability`, `checkAvailability` (`checkCart`), `freeForDates`, `storeToday`.
- `src/server/uploads.ts`: `presignUpload` (kind permission, customer check for ID proofs, `Upload` row, 5-minute POST policy to private `tmp/<uploadId>`), `completeUpload` (owner only, atomic pending → used, ≤ 5 MB + 1 read, `reencodeImage`, public `products/<hex>.webp` or private `booking-photos/<hex>.webp`, raw deleted in `finally`), `placeholdersFor`.
- `src/server/images.ts`: `sniffImageType`, `reencodeImage` (WebP q82, rotate, ≤ 2400 px, ≤ 40 MP, no metadata, placeholder).
- `src/server/storage.ts`: `ObjectStore` with S3 (presigned POST/GET, SSE-KMS on private, `S3_ENDPOINT`), local dev (`.data/storage`, HMAC-signed policies and GET links) and in-memory (tests) drivers; `objectStore()`, `setObjectStore()`, `usingLocalStore()`.
- `src/server/authorize.ts`: `demand()` (second permission inside a handler, audited `access.denied`), `holds()`.

**Routes (new):** `src/app/api/categories{,/[id]}`, `products{,/[id],/[id]/availability,/bulk,/by-barcode/[code],/facets,/labels}`, `availability/check`, `uploads/presign`, `uploads/[uploadId]/complete`, dev-only `dev/storage/[...path]`.

**Shared changes:** `src/validators/upload.ts` (`UPLOAD_KINDS`, `UPLOAD_RULES`, `uploadPresignSchema`, `UploadId`); `src/validators/product.ts` (`productListQuerySchema`, `productLabelsQuerySchema`, `productStateSchema`, `AVAILABILITY_MAX_DAYS` 400 on `availabilityQuerySchema`); permissions `products:delete` (Admin), `uploads:create` (Staff, Admin); error `PRODUCT_IN_USE`; `Upload.placeholder`; env adds `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and requires the S3 settings in production; CSP `connect-src` adds the private bucket; `next/image` remote pattern for the CDN; `sharp` and `@aws-sdk/{client-s3,s3-presigned-post,s3-request-presigner}` 3.1170.0 pinned; `.data/` git-ignored.

**Frontend (service layer only):** `src/services/uploads.ts` (`presignedUpload`: presign → XHR form POST with progress and abort → complete); `products.uploadImage` uses it; `products.update` sends `If-Match`; `products.labels` (live + mock); `http.patch(…, { ifMatch })`; `ProductLabel` type.

**Tests:** `src/server/b3-inventory.server-test.ts`, 30 tests (permission matrix incl. the admin MFA gate and audited denials; DELETE step-up; upload ownership and kinds; Staff out-of-service shape; cost price; ETag, stale and racing edits; If-Match mismatch; floats/strings/negatives/1e300 refused; server-owned fields ignored; audit before/after + `availabilityRev`; form-rule wording on merged PATCH; duplicates; `STOCK_BELOW_BOOKED`; `PRODUCTS_HAVE_BOOKINGS` on PATCH, bulk, DELETE; `PRODUCT_IN_USE` + photo removal; presign size/type and policy fields; HTML-as-JPEG, PNG-as-JPEG, corrupt JPEG, oversized object; EXIF gone, WebP, 3000×1000 → 2400×800, raw deleted, single use; private booking photos; foreign/blob/missing/tmp photo URLs refused, seed paths kept; check = `getAvailability()` across 13 ranges × reserved/returned/overdue and multi-unit; conflicts + next free start; timeline windows + `freeByDay` + 400-day cap; free-for-dates list; barcode case and injection-shaped codes; list search is literal; labels order + 100 cap; facets; categories). The production-CSRF test in B1 now sets the S3 env.

**Verification:** typecheck, lint, build clean; `npm test` 145/145; `npm run test:server` 214/214; `npm run e2e` 7/7 (mock mode). Live walk-through (Playwright script against `next dev` on :3100 with an in-memory replica set and the seed; `NEXT_PUBLIC_API_LIVE=auth,users,settings,categories,products,availability`; local store): admin enrolment, inventory list (24 rows) + search, product detail + timeline, edit (PATCH 200 with `If-Match "3"` → version 4), new product with a photo (presign 200 → `/api/dev/storage/upload` 204 → complete 200 → `POST /api/products` 200; stored WebP 1200×1600, no EXIF), categories tab, labels page, staff POS scan of a lower-case barcode, unknown barcode message, sale-line check (`available`, 20), dates picker (61 days, 8 booked/cleaning), staff price PATCH 403. Server log clean apart from aborted page streams when the script navigated away.

**Still on mocks:** dashboard, customers, bookings, orders/POS checkout, reports, emails, kiosk, wishlists. **Open:** orphaned public photos (removed or never saved) need a cleanup job; no screen for DELETE; customer names in the timeline need decrypting after B4; `bookings.uploadPhoto` → presigned flow in B5; ID-proof completion in B4.

## Phase plan (estimates in dev-days, one developer)

| Phase | Scope | Screens | Est. |
|---|---|---|---|
| 2 | App shell, route groups, middleware, NextAuth, User, `/setup`, invites, tokens → Tailwind, typed API client + mocks, shared components, lint rules (no `src/models` in client code, no raw hex) | A-01–A-03, S-01, S-02 | 5–7 |
| 3 ✅ | Product CRUD, images, barcode scan/generate, labels (browser print), availability timeline | AD-02–AD-05 | 5–6 |
| 4 | StoreSettings, staff management, AuditLog | AD-06, AD-08, AD-10 | 3–4 |
| 5 ✅ | Register, cart, sale **and rental** checkout, mixed carts, customers quick add, held carts, wishlist loader (mocked) on mock services. Left: invoice PDF, P-04/P-05 routes, P-13/P-14 | P-01, P-03 (P-02 early) | 6–8 |
| 6 | ~~Rental lines, blocked-day picker, mixed cart, conflicts~~ (done in 5 on mocks); transactional availability in the real handler, calendar | P-12 | 3–5 |
| 7 ✅ | Bookings (list, calendar, timeline), booking detail, pickup, return (fees, deposit refund), extend, cancel, complete, payments; customers list and profile. Left: edit dates (T2), void, merge | P-06–P-11, P-13, P-14 (as AD-11/AD-12 screens, D-140) | 5–7 |
| 8 | Kiosk pairing, catalogue, wishlist, handoff, POS wishlist loader | K-01–K-06, AD-07, P-02 | 4–6 |
| 9 | Dashboard, reports + CSV, emails | AD-01, AD-09 | 4–5 |
| 10 ✅ | Release quality: state audit, a11y, motion, responsive, performance, consistency, error pages, tests, backend handoff (frontend). Left for the backend: concurrency and invariant tests on the real handlers, backups, deploy | — | 4–6 |

Order: 2 → 3 → 5 → 6 → 7. Phase 4 can run alongside 3. Phase 8 needs 3 and 5. Phase 9 needs 5–7.

## Staff follow-up (2026-11-18): phone, WhatsApp invites, delete
Owner request: "when inviting one staff from admin side, number is required too, also when inviting send the link to the whatsapp too automatically, delete staff details also required in the admin side." Decisions D-320–D-322 (numbered from D-320 because B4 was using D-291 onwards in parallel).
- **Phone (D-322):** `src/validators/user.ts` `staffPhoneSchema` (required on invite; `+`, 8–15 digits incl. country code; spaces/dashes/brackets; single spaces stored). `User.phone` (optional on the model), `UserDTO.phone`, seed and mock fixtures carry phones (Vikram Rao has none, to show that case). Staff list shows the phone under the email.
- **WhatsApp (D-320):** `src/server/whatsapp.ts` (`sendInviteWhatsApp`, Cloud API template message, 8 s timeout, `setWhatsAppTransport` for tests; failures logged without number or link), `src/lib/whatsapp.ts` (digits, message text, `wa.me` URL; client-safe). `inviteUser` and `sendLink('invite')` send after the email and return `whatsapp: sent | failed | off`; reset links stay email-only. Env: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_INVITE_TEMPLATE` (`staff_invite`), `WHATSAPP_TEMPLATE_LANG` (`en`), `WHATSAPP_API_VERSION` (`v23.0`); not production-required. UI: `staff/WhatsAppInvite.tsx` (sent line, or "Open WhatsApp" button, or "no number on file") in the invite result and the resend modal.
- **Delete (D-321):** `DELETE /api/users/[id]` → `deleteUser` (step-up; `SELF_CHANGE_NOT_ALLOWED`; `LAST_ADMIN` under the `lock:admins` counter; invited → row deleted; otherwise tombstone: email `deleted-<id>@deleted.invalid`, phone/password/MFA/token/IP hash erased, `deactivated`, `sessionVersion`+1, AuthSessions revoked, `deletedAt`). `listUsers`, `findRow`, `updateUser` skip deleted people (404). `api.users.remove()` live + mock. Staff menu: Delete for everyone but yourself (disabled with a reason), with a confirm that says what is erased and kept.
- **Docs:** backend api-contract §3 B2 rows + DTO notes, 01-analysis api-contract §3.2, permissions.md (rule, route map, `user.delete`), data-model.md (`phone`, `deletedAt`), `.env.example`.
- **Verified:** `npm test` 145/145; `test:server` 220/221: 7 new tests in `b2-account.server-test.ts` (phone rules, WhatsApp template/digits/resend/no-reset, failed and unconfigured sends don't block, delete step-up + self, invite delete kills the link, tombstone erasure + sessions + list + 404s + audit without PII + email reusable, two admins deleting each other), DELETE row in the permission matrix; the failure is `b0-models` `phoneKey` from B4's concurrent Customer rewrite. Mock-mode Playwright walk-through of `/admin/staff` 14/14, no console errors. `next build` not re-run because B4's `src/server/customers.ts` doesn't typecheck yet.

## Phase B4: Customers, encrypted personal data, audited ID proofs (2026-11-18) ✅
Owner's B4 prompt. Decisions D-291–D-297. Contract: `docs/backend/api-contract.md` §3 B4 (as built) and §5 #24–#30.

**Files.**
- Server: `src/server/customer-pii.ts` (seal/open per customer + field, blind indexes, masks), `customers.ts` (list/search/filters, profile, bookings, duplicates, contact, create, update, erasure, merge), `id-proofs.ts` (presign, finalise with image/PDF checks, signed view, remove), `booking-money.ts` (ledger → booking/order money and summaries with the shared invoice maths; for B5 too), `customer-migration.ts`.
- Routes: `src/app/api/customers/route.ts`, `[id]/route.ts` (GET, PATCH, DELETE), `[id]/contact`, `[id]/duplicates`, `[id]/bookings`, `[id]/merge`, `[id]/id-proofs` (+ `presign`, `[proofId]` GET/DELETE).
- Model: `src/models/Customer.ts` rewritten (`phoneEnc`, `phoneIndex` unique partial, `legacyPhoneIndex`, `emailEnc`, `emailIndex`, `addressEnc`, `idProofs.storageKeyEnc`, `retainUntil`, `mergedInto`; plaintext fields, `phoneKey` hook and text index gone). `StoreSettings.privacy.financialRetentionYears` (validator, defaults 8, model).
- Validators: `customerListQuerySchema`, `idProofPresignSchema`, `idProofCompleteSchema` (file name stripped of folders and control characters), `customerMergeSchema`, `CUSTOMER_LIST_FILTERS`, `CustomerUpdateData`; `ID_PROOF_TYPES` without WebP.
- Permissions: `customers:read_pii` (Admin, Staff).
- Scripts: `scripts/encrypt-customers.ts` (`npm run db:encrypt-customers`), seed inserts pre-B4 customers then runs the migration and stores the sample ID as a private WebP.
- Frontend: `src/services/customers.ts` (live `uploadIdProof` via `postForm` from `uploads.ts`, `contact`, `bookings`, `merge`, `remove`), mocks for the four new methods, `CustomerContact` + `contactMasked` in `types.ts`, Contact card Show/Edit (`ProfileCards.tsx`), ID-proof copy (JPG, PNG or PDF), GlobalSearch → profile.

**Rules as built.**
- Context `customer:<id>:<field>` as AAD: a ciphertext copied to another record or field fails to open (tested). A value that won't open shows as `••••` in lists and logs `customer field did not decrypt` with the id only.
- Search: email (`@`) exact; phone-like with 7+ digits exact on either phone index; otherwise a regex-escaped, case-insensitive name contains. Sorted by name (collation en/2). Filters narrow candidates from bookings (`reserved`, `picked_up`, live statuses, `depositTotal > 0`; `no_bookings` with `$nin`) before the money maths.
- `DUPLICATE_PHONE`: lookup over both indexes (friendly details), the unique index as the race backstop (same code).
- Audits: `customer.create`/`update` carry `meta.fields` only; `contact.view` and `id_proof.view` are critical and written before the values; add/remove/merge/delete in the change's transaction.
- Erasure refusal: `open_booking` (reserved/picked_up) or `money_outstanding` (live balance or any deposit held).
- Merge: duplicate updated first (frees its unique index), survivor second, then bookings and orders; a survivor holding only the legacy copy of the duplicate's number is promoted.

**Tests (19 new, `src/server/b4-customers.server-test.ts`).** Permission matrix (anonymous 401, Staff allowed/forbidden + `access.denied`, Admin step-up on the three ↑ routes); database dump after create/edit/upload has no phone digits, email, address or `id-proofs/` key, and audits hold no values; masks; search formats, partials, literal names; 3 contact + 2 proof views = 5 rows; a failing audit write refuses both with no values; duplicate phone on create/edit and a 4-way race (one wins); duplicates by email; presign types/sizes (WebP, SVG, 5 MB + 1 refused); EXIF gone, raw deleted, single use, not creator/other customer refused, file name sanitised; PDF checks (HTML, `/JS`, `/Launch`, `/EmbeddedFiles`, `/J#61vaScript`, PNG-as-PDF, PDF-as-PNG); removal deletes the file; erasure keeps orders/bookings/payments and totals, clears pickup ID note and the wishlist, ~8-year `retainUntil`, idempotent; erasure refused (out, deposit held); merge (moves, fills, re-seals, tombstone 404, number freed); profile money and `…/bookings` agree, `balance_due` and `no_bookings` filters; migration (no plaintext, legacy duplicate, idempotent byte for byte, search + duplicates + edit of the legacy copy, `DUPLICATE_PHONE` against either) and a resumed run. Updated: `b0-models` (no plaintext fields stored), `infra` (unique `phoneIndex`, legacy allowed).

**Verification.** typecheck, lint, build; `npm test` 145/145; `test:server` 249/249; Playwright flows 7/7 (mock mode). Live walk-through on an in-memory replica set with `next dev -p 3100` (`NEXT_DIST_DIR=.next/live`, live `auth,users,settings,categories,products,availability,customers`), Staff, 18/18: masked list; `098201 23456` finds Aditi; profile masked with "Partly hidden"; Show → full phone/email with `tel:`; Edit prefilled with the full number; save; PNG upload via presign → `.data/storage` → finalise; View opens `/api/dev/storage/private/id-proofs/<hex>.webp?exp=…` (200, image/webp), the seeded sample too; Remove disabled for Staff; `9930011872` finds both Snehas; Duplicates card; POS search `9820123456` → masked card; quick add with Aditi's number → "Aditi Rao already has this number." + "Use Aditi Rao"; new customer added. Seed output: 34 encrypted, 1 legacy duplicate, 0 plaintext; a second migration run changed nothing; database dump after the walk-through: 36 customers, no plaintext fields, digits, emails or keys; audit: `customer.contact.view` 10, `customer.id_proof.view` 15, `customer.id_proof.add` 8, none with PII. Not run: `npm run audit` (the audit project's web server timed out on start), the puppeteer scripts in `scripts/e2e/`.

**Known limits.** Partial phone search is gone in live mode. Notes are free text in plaintext (the prompt's call). Merge drops the duplicate's second, different number. Wishlists keep a plaintext phone until purge (B6). The retention purge and orphan-file cleanup are not built. The mock keeps unmasked values.

## Phase B5: Booking engine, payments ledger (2026-11-18) ✅
Owner's B5 prompt. Decisions D-298–D-316. Contract: `docs/backend/api-contract.md` §3 B5 (as built) and §5 #31–#38; state machine as built: `docs/backend/booking-state-machine.md` §3.

**Files.**
- Server: `src/server/checkout.ts` (plan = price + check, `quoteOrder`, `createOrder`), `booking-transitions.ts` (`TRANSITIONS`, pickup, return + dry run, extend + dry run, date edit, cancel, complete, notes, `completeFinishedCleaning`), `orders.ts` (payment, refund, void), `ledger.ts` (order lock, `postPayments` with receipts and audit rows, `issueNumber`/`issueInvoiceNumber`, `refreshOrderStatus`, `checkMethod`), `booking-views.ts` (booking/order DTOs, detail with presigned photos and collisions, lists, counts, order list/detail), `db-validators.ts` (`$jsonSchema` for bookings and payments); `booking-money.ts` gained `loadOrderLedger` and `outcome` on line DTOs; `api-route.ts` accepts `idempotent` as a function; `authorize.ts` `userOf`.
- Routes: `src/app/api/orders/route.ts` (GET, POST), `orders/quote`, `orders/[id]` (GET), `orders/[id]/{payments,refunds,void}`, `bookings/route.ts` (GET), `bookings/counts`, `bookings/[id]` (GET, PATCH), `bookings/[id]/{dates (PATCH),pickup,return,extend,cancel,complete}`.
- Models: `Order.ledgerRev`, `Order.opKeys`; `Booking.pickedUpOn` (early pickup starts the window); `Product.stockQty` minimum 0.
- Validators: `orderQuoteSchema`, `orderListQuerySchema`, `bookingListQuerySchema` (+ `orderId`), `bookingCountsQuerySchema`, `voidSchema`, `bookingDatesSchema`.
- Permissions: `bookings:cancel` moved to Admin (D-302).
- Scripts: `db:indexes` and the seed apply the collection validators; `check:bookings` follows D-302.
- Frontend: `services/bookings.ts` (`uploadPhoto` → `presignedUpload('booking_photo')`, `orderId` filter), `services/orders.ts` (`quote`, `email` gated until B7), mocks (`quote`, Admin-only cancel, `{ key, url }` photos, `orderId`), `OrderQuote`/`QuoteTotals` types, `PhotoPicker` (keys + preview links), `bookingActionState` (Staff cancel disabled).

**Rules as built.**
- Checkout: re-run lookup by `idempotencyKey` → product lock (`$inc availabilityRev`, sorted) → products/customer/settings/bookings re-read through the session → `priceCart` per bill + staff cap (`orders:discount_any`, audited denial) + backdate (`bookings:backdate` + reason, `BACKDATE_NOT_ALLOWED`) + payment rules (methods, no overpay per kind, sale in full, min advance) + `checkCart` → sale order (invoice number, guarded stock decrement) and rental order + booking (snapshots) → payments, one receipt, audit (`order.create`, `booking.create`, `booking.backdate`, `payment`) → wishlist claim when stored (D-309). Answer built after commit; 201.
- After checkout: order lock first; from-status checked; amounts from snapshots + ledger + settings; audit in the transaction. Pickup: `PICKUP_TOO_EARLY`, deposit and (optionally) balance before handover unless `bookings:override_balance` + reason, photo keys checked, early pickup re-checked (D-306). Return: future/before-pickup dates refused, backdate needs the capability + reason, late fee per line from `settings.rental.lateFee` (override needs `bookings:override_late_fee`, audited `fee.waive`), settlement order rent → late → damage from the deposit offset then payments (D-196), `ReturnRecord` per line, non-good lowers `usableQty` (out of service at 0, audited). Extend: TX+L, `latestEnd` on conflict, extension fee at the snapshot rate. Date edit (no UI): forward only for Staff, pro-rata per-day re-price (D-313). Cancel: Admin; `REFUND_EXCEEDS_PAID`/`DEPOSIT_REFUND_EXCEEDS_HELD`; step-up with refunds. Complete: note required when cleaning ends early (`completedOn`).
- Payments: append-only rows; `paid`, balances and `Order.status` from `invoiceTotals`; refunds capped at money in for charges (deposits and offsets excluded) less refunds; deposit refunds at what's held.

**Tests (33 new, `src/server/b5-bookings.server-test.ts`).** 50 parallel checkouts on a one-unit dress (1 × 201, 49 × 409 "no longer available", one order, booking counter at 1); 6-way race on a 2-unit item (exactly 2); the 5-day + 2-buffer = 7 blocked days edge; same-key replay byte for byte, 5-way double tap, different body → `IDEMPOTENCY_KEY_REUSED`, missing key → 400, crash re-run of checkout and of a payment (no second row); a price on a line → 400, top-level totals ignored, discount cap (+ audit) and admin override, overpay, sale paid in full, "Deposit offset" refused, snapshot price after a price change, mixed cart all-or-nothing, backdate Staff/Admin; every illegal transition from all 5 statuses (status unchanged), table ↔ route permissions, audit rows per transition; late damaged return (dry run writes nothing, Staff backdate/override refused, fees from settings, receipt, unit out of service, window = return + buffer); extend conflict with `latestEnd` then success; cancel Admin-only + step-up + cap + dates released; date edit backward refused, conflict, success + audit; foreign photo key refused, notes audited; racing payments (one refused); ledger sum = paid, status derived; refunds 403/step-up/cap/audit reason; append-only + validator code 121 for fractional, zero and unknown-kind payments and a backwards window or unknown status; void permissions and effects; list filters, counts, order search; quote prices + next free start with no writes; anonymous 401 on every route.

**Verification.** typecheck, lint, build; `npm test` 145/145; `test:server` 297/297; `check:bookings` 345, `check:checkout`, `check:availability`, `check:contrast` green; Playwright flows 7/7 (mock, production build). Live walk-through on an in-memory replica set (`next dev -p 3100`, `NEXT_DIST_DIR=.next/live`, live `auth,users,settings,categories,products,availability,customers,orders,bookings`, seed passed the new validators): Staff 12/12 (sign-in; keyboard + scanner rental checkout with the customer found by whole phone → booking and receipt numbers, order searchable; a second till takes the item via the API before F4 → the conflict alert, nothing confirmed; orders list; return from the bookings list → in cleaning; late-return quote with late fee and suggested refund; pickup with the ID check and the deposit in Cash → `picked_up`, deposit held, second receipt, audit row; pickup with a condition photo → presign, local store, complete, key saved, 15-minute link served; extend dry run + save; Staff cancel → 403 and a disabled button; calendar; customer profile bookings; detail totals and history), Admin 4/4 (sign-in + TOTP enrolment, bookings list, cancel with a ₹800 refund → step-up dialog → retried with the same key → cancelled, paid 0, refund audited; refund on another booking without a second prompt). Console errors: only the browser's lines for the expected 409 (lost race) and 401 (sign-in code step, step-up challenge).

**Known limits.** Confirmation/cancellation emails, invoice PDFs and order emails are B7 (`orders.email` answers "not switched on yet" in live mode). Kiosk wishlists stay in the dev store until B6, so a live checkout from a list doesn't mark it ordered. `PATCH /api/bookings/[id]/dates` and `POST /api/orders/[id]/void` have no screen. Counters are per store year even with `resetsYearly` off. The register still prices client-side with `pricing.ts` (the server re-prices; `orders.quote()` exists for a later screen).

## Phase B6: Kiosk pairing, catalogue, wishlists (2026-11-18) ✅
Owner's B6 prompt; contract `docs/backend/api-contract.md` §3 B6 (+ "As built", §5 #39–#44). Decisions D-323–D-333.

**Server**
| File | What |
|---|---|
| `src/server/devices.ts` | create (code = 8 random digits, `pepperHash('kiosk-pairing:'+code)`, 10 min, no collision with live codes), new code, rename, revoke (`revokedAt`, unsets token/code), pair (one conditional `findOneAndUpdate`, unsets the code), `deviceCookies()` (two paths, HttpOnly, SameSite=Strict, Max-Age 400 d, Secure over https) |
| `src/server/kiosk.ts` | `KIOSK_PRODUCT_FIELDS`/`KIOSK_IMAGE_FIELDS`, `kioskProductDto` (primary photo first, prices only when shown), catalogue (one aggregation: filters, word search over name/colour/tags/category, sorts incl. price per mode, `$facet` paging), facets, featured, product, availability (today ≤ from, ≤ 30 days, ≤ 2 years; `freeForDates`), exit PIN (argon2, 5 fails/15 min → 60 s lock row) |
| `src/server/wishlists.ts` | create (event date ≥ store today, visible + mode offered else `unavailableProductIds`, sealed phone, `nextSeq('wishlist')`, code retry on duplicate), lazy expiry, queue (masked phone, thumbs, same number by index, contested), lookup (miss throttle, audit), claim (atomic; holder may re-claim), dismiss |
| Routes | `src/app/api/devices/{route,[id]/route,[id]/code/route,pair/route}.ts`, `src/app/api/kiosk/{settings,catalogue,facets,featured,products/[id],products/[id]/availability,wishlists,exit}/route.ts`, `src/app/api/wishlists/{route,[code]/route,[code]/claim/route,[code]/dismiss/route}.ts` |
| Changed | `api-route.ts` (device before session), `session.ts` (`X-TBV-Background` → `touch: false`), `Wishlist` model (`phoneEnc`, `phoneIndex`; no plaintext), `customers.ts` erasure by index, settings TTL default 2 h, `products.ts` exports `ProductRow` |

**Tests** `src/server/b6-kiosk.server-test.ts` (28): pairing (step-up, keyed hash, single use, race of 3, expiry, per-IP 5 then 429, 60 across IPs, Secure over https, new code replaces tablet); revocation (next request 401 on every kiosk route + wishlist send, idempotent, 404 unknown, lastSeenAt refresh, device kept off staff routes, list has no secrets, rename); catalogue (exact key set on catalogue/featured/product, image keys, no SKU/stock/cost/deposit/buffer/status leak, prices hidden by setting, hidden/archived/out of use excluded, filters/search/sort, escaped regex, Admin preview yes, Staff no, Admin can't send); date check (buffer counted both sides, not rentable, past and > 30 days refused); wishlists (alphabet, 2 h, replay, key reuse, no phone digits at rest, unavailable ids, past event, full phone + audit without code, expiry 410 + queue sweep, 30 misses → 429 per user, 4-way claim race with names, holder re-claim, dismiss transitions, queue order/mask/same number/contested/thumbs); exit PIN (countdown, lock, right PIN refused while locked, audit without PIN, other kiosk unaffected); permission matrix (12 routes × anon/staff/admin/device).

**Frontend**
| Where | What |
|---|---|
| `src/services/devices.ts` + `mock/devices.ts` | list, create, newCode, rename, revoke, pair; live with `isLive('kiosk')` |
| `src/services/http.ts` | `DEVICE_REVOKED_EVENT`; `background` option → `X-TBV-Background: 1`; `wishlists.queue()` uses it |
| `src/app/(kiosk-pair)/` | layout (KioskShell only), `/kiosk/pair` page + loading, `PairingForm` (8 slots, keypad ≥ 56 px, typed digits, `PAIRING_CODE_INVALID`, `RATE_LIMITED` countdown, offline) |
| `src/app/(kiosk)/layout.tsx` | `requireDeviceOrAdmin()`; `KioskSession` sends a revoked tablet to pairing (full load, wishlist cleared) |
| `src/app/(admin)/admin/devices/` | AD-07: table (status: paired / waiting / code expired / revoked; paired, last seen), Add kiosk → name → step-up → code dialog (large lining digits, countdown, "New code" when expired), rename, pair a new tablet, revoke (confirm); sidebar item, prefetch, loading |
| `src/components/pos/useOpenWishlist.tsx` | customer match accepts a masked phone that ends the kiosk number (B4 masking broke the live match) |

**Live walk-through 23/23** (see PROGRESS). Screens live: K-01 to K-06, AD-07, P-02. Still mocked: dashboard, reports, emails, invoice PDF.

## Phase B7: Invoices, PDFs, email, reminders, reports, audit API (2026-11-19) ✅

The owner's B7 prompt. Decisions D-334–D-342; contract `docs/backend/api-contract.md` §3 B7 "As built" and §5 #45–#51; email, cron and DNS guide `docs/backend/email.md`.

**Server**
| File | What |
|---|---|
| `src/server/invoice-pdf.ts` | PDFs from plain react-pdf nodes through `@react-pdf/layout` + `@react-pdf/render` + `pdfkit` (React's server build can't run react-pdf's reconciler); A4 and 80 mm auto-height; Geist (OFL, `src/server/fonts`) for ₹; ligatures off; invoice/slip and rental receipt |
| `src/server/documents.ts` | Which document an order means (sale invoice, rental invoice, booking slip, receipt), private storage (`documents/<orderId>/…`, emailed copies `documents/sent/…`), 5-minute signed URLs, 7-day emailed link tokens (HMAC, constant-time check, `documents/` keys only) |
| `src/server/notifications.ts` | Booking confirmation, cancellation notice, emailed documents (link, audited without the address), test emails, new-device sign-in alert (`User.knownDevices`) |
| `src/server/reminders.ts` | `runDaily`: 09:00 store-time guard, once per store day, T7a, pickup/return/overdue/thank-you (rentals and sales) |
| `src/server/email.ts` | `sendEmail` with once-only `dedupeKey` claims (+ Resend `Idempotency-Key`), retries ≤ 3, `[Test]` sends, dev outbox |
| `src/server/reports.ts` | Revenue, items, overdue/late fees, staff as aggregation pipelines; balances via the invoice maths; CSV through `src/lib/report-csv.ts` |
| `src/server/dashboard.ts` | KPIs, today/tomorrow schedule, alerts (late return colliding with a later booking, overdue, balance due, fully booked for 30 days); money KPIs only with `dashboard:read_money` |
| `src/server/audit-query.ts` | Read-only audit list, `(at, _id)` cursor, filters |
| `src/server/counters.ts` | `counterName`: `<series>:<year>` or `<series>:all` (D-336) |
| `src/lib/invoice-text.ts` | Document wording shared by the HTML template and the PDF (`documentTitle`, `totalRows`, `depositRows`, `bookingPositionRows`, payment labels) |
| Models | `EmailLog.dedupeKey` (unique partial) + `attempts`; `User.knownDevices` |
| Routes | `dashboard`, `reports/[name]`, `orders/[id]/invoice`, `orders/[id]/email`, `documents/[token]`, `emails/test`, `audit`, `cron/daily` (GET, POST); confirmation after `POST /api/orders`, notice after cancel |
| Config | `next.config.ts`: PDF engine external, font traced into the PDF functions; `vercel.json` hourly cron; `.env.example` lists every live service |

**Tests** `src/server/b7-documents.server-test.ts`, 21: invoice numbers under 30 parallel checkouts and 200 parallel `$inc`; continuous series without yearly reset; cron auth (missing, wrong, no "Bearer", an Admin session, both methods); parallel and forced runs send each reminder once, address-less customers skipped; failed send retried then never again, recipient hashed; replayed checkout sends one confirmation; revenue and staff money = the payments ledger; balances and deposits = the invoice maths; items units and top-first; CSV BOM, filename, audit, Staff 403; bad ranges and unknown reports; PDFs private, 303, regeneration keeps the number; rental/thermal/receipt and cross-order 404s; email link not attachment, link opens, forged/altered/expired 404, audit without address; no address → `VALIDATION_FAILED`; cancellation notice; dashboard money Admin-only; audit cursor (a row written mid-paging), filters, bad cursor, GET only; test emails + 10/h; new-device alert; permission matrix (6 routes × nobody/kiosk/Staff/Admin). Totals: `test:server` 370/370, `npm test` 146/146.

**Frontend (service layer only)**
| Where | What |
|---|---|
| `src/services/http.ts` | `text()` returns `{ text, filename }` from Content-Disposition and fires `tbv:unauthenticated` on 401 (G-12) |
| `src/services/reports.ts` | CSV uses the server's filename |
| `src/services/orders.ts` | `email()` live with `emails`; drops a masked `to` (the server uses the address on file) |
| `src/components/print/*`, `DetailParts.tsx` | Wording moved to `src/lib/invoice-text.ts` (no visible change) |

**Live walk-through 24/24**, no console errors (in-memory replica set, `next dev -p 3120`, every service live): Admin enrols → AD-01 dashboard (11 KPIs, 14 alerts) → AD-09 five tabs → CSV `staff-…-to-….csv` → AD-11i Download PDF (private signed URL, `application/pdf`) → Email (queued; outbox holds a link; the link opens the PDF for anyone holding it, a tampered link is 404) → AD-13 test send → `GET /api/audit` shows `order.email` → cron 401/401/200 (`{ sent: pickup 2, return 3, overdue 1, thank-you 5 }`) → Staff: no money KPIs, reports and audit 403, POS invoice PDF. Screens live: AD-01, AD-09, AD-11i PDF + email, P-01 email, AD-13. No screen left on mocks; AD-10 (audit page) not built.

**Open for B8 / go-live:** Resend domain and DNS, production env (`RESEND_API_KEY`, `EMAIL_FROM_DOMAIN`, `CRON_SECRET`), Vercel plan for an hourly cron, S3 lifecycle on `documents/sent/` (8 days), `npm run db:indexes`, the AD-10 screen.

## Auth follow-up (2026-11-19): no two-step sign-in, first sign-in password change (D-343) ✅
Owner request: "remove the TOTP; users go straight in; on first login ask once to reset the password; after that, never again."

**Server**
| Where | What |
|---|---|
| `src/server/login.ts`, `src/auth.ts`, `POST /api/auth/login` | One step: no `mfaCode`, no `MFA_REQUIRED`/`MFA_INVALID`; returns `mustChangePassword = !passwordChangedAt` |
| `src/server/guard.ts`, `session-dto.ts`, `actor.ts` | `mfa`/`mfaRequired` → `mustChangePassword` (read from `passwordChangedAt` on every request) |
| `src/server/api-route.ts`, `src/lib/auth/permissions.ts` | MFA gate → `PASSWORD_CHANGE_REQUIRED` (403) outside `PASSWORD_CHANGE_EXEMPT` (`public`, `session:self`); step-up methods `['password']` |
| `src/server/page-auth.ts`, `policy.ts` | Redirect to `/account/security?first=1`; `ADMIN_MFA_PAGE_GATE` removed |
| `src/server/account.ts`, `users.ts` | Enrolment, recovery codes, MFA off/reset removed; step-up checks the password only; delete erases any old `mfa` data |
| Deleted | `src/server/{totp,mfa}.ts`, `totp.server-test.ts`, `/api/auth/mfa{,/enroll,/enroll/verify,/recovery-codes}`, `/api/users/[id]/mfa/reset` |
| Models / settings | `User.mfa` and `StoreSettings.security` removed (old values ignored; `toJSON` strips `mfa`) |

**Frontend**
| Where | What |
|---|---|
| `LoginForm.tsx` | Code step removed; `mustChangePassword` → `/account/security?first=1` |
| `AccountSecurity.tsx`, `page.tsx`, `loading.tsx` | Two-step card removed; `?first=1` (or the session flag) shows only the password form ("Save and continue" → role home) |
| `SessionProvider.tsx`, `services/http.ts` | `tbv:password-change` event on 403 `PASSWORD_CHANGE_REQUIRED` routes to the password page |
| `StepUpDialog.tsx` | Password only |
| Settings, Staff | Security tab and "Reset two-step sign-in" removed |
| Services + mocks | `account.{mfaStatus,startMfa,verifyMfa,regenerateRecoveryCodes,disableMfa}`, `users.resetMfa`, `mfaEnrolled` removed |

**Verified:** typecheck, lint; `npm test` 146/146; `test:server` 356/356. Not run: Playwright (`npm run e2e`, `npm run audit`).


## Auth follow-up (2026-11-19): access requests (D-344) ✅
Owner: "How to get access" on the login page didn't do anything useful; give it real functionality.

| Where | What |
|---|---|
| `src/validators/auth.ts` | `accessRequestSchema` (name ≤ 80, email, note ≤ 500; no links or angle brackets) |
| `src/app/api/access-requests/route.ts`, `src/server/account.ts#requestAccess` | Public, always `202`; after the response emails every active admin unless the email has an account; audit `user.access_request`; `ACCESS_REQUEST_EMAIL_LIMIT` 1/day + 5/IP/hour |
| `src/lib/email-templates.ts`, `src/lib/email/{templates,samples}.ts` | New `access-request` template (Admin audience; previews in Settings › Emails) |
| `src/lib/auth/{types,live,mock}.ts` | `auth.requestAccess()` |
| `src/app/(auth)/signup/` | `RequestAccessForm`: form → "Request sent" with next steps; 429 reads "Request already sent" |
| `src/app/(admin)/admin/staff/` | `?invite=1&name=&email=` opens `InviteModal` with `initial`; URL cleared on close |
| Tests | `b2-account.server-test.ts`: matrix row + 3 tests (admins emailed with the prefill link; same answer and no mail for an existing account; 1/day and link refusal) |

Verified: typecheck, eslint, `npm test` 147/147, `npm run test:server` 360/360; headless browser against the dev server: login → "How to get access" → validation → submit → "Request sent", `.data/outbox` has the email for both active admins. Not run: Playwright suites; admin-side prefill not clicked through.

## Phase B8: Security tests, monitoring, hardening, backups (2026-11-19) ✅
The owner's B8 prompt: prove the backend's security and make it release-ready. Decisions D-347–D-365. Review: `docs/backend/asvs-review.md` (ASVS 4.0.3 L2, 258 requirements: 186 pass, 23 fixed in B8, 42 N/A, 4 owner decisions, 3 go-live steps).

| Where | What |
|---|---|
| `src/server/b8-matrix.server-test.ts`, `docs/backend/route-matrix.md` | Permission matrix generated from every route file (104 handlers) × signed out / Staff / Admin / paired kiosk / cron: 401, 403 naming the permission, or past the guard and never 5xx on a junk request; GETs without params 2xx; first-sign-in gate; always-on step-up. Declarations pinned in the generated table (`UPDATE_ROUTE_MATRIX=1`) |
| `src/server/b8-security.server-test.ts` (30) | Logs (route labels hide path tokens, no email/password/phone/address, forged request ids replaced, crash → scrubbed `http.error`, slow query with request id, cron events), health check, step-up for Admin invites and reset links, password pepper + upgrade, breached password at sign-in, key rotation v1 → v2 (resume, idempotent, old links, rollback can't read v2), bad key reported, URI/role/grant checks, audit TTL, double-booking detector (incl. late returns, cron alert), restore check, incident sign-out, dev routes on Vercel prod, suites present in CI |
| `src/server/b8-database.server-test.ts` (5) | Auth-enabled replica set, SCRAM-SHA-256 users from `db-roles.ts`: `bv_migrate` builds indexes/TTL/validators but can't read or write documents; `bv_app` signs in, saves a customer, checks out a paid rental, and is refused (code 13) every update/delete of audit rows, payments, receipts and every index/validator/collection/user change; `bv_reports` reads and runs the restore check; root and anonymous refused; SHA-1 login fails |
| `src/server/log.ts`, `api-route.ts`, `db.ts`, `login.ts`, cron route | Structured JSON logs, AsyncLocalStorage request ids, `routeLabel`, `scrubText`, events for alerts, `db.slow_query` (driver command monitoring, `SLOW_QUERY_MS`), `logJob`; `no-console` + append-only raw-write lint rules |
| `src/server/env.ts`, `db.ts` | Production: TLS + SCRAM-SHA-256 URIs only; privileged/anonymous DB user refused (`db.privileged_user`); `autoIndex`/`autoCreate` off; `MONGODB_MIGRATE_URI` for `db:indexes` |
| `src/server/crypto.ts`, `key-rotation.ts` | Versioned keys (`DATA_ENCRYPTION_KEY_VERSION`, `_PREVIOUS`), dual blind-index lookups (`blindIndexes`, `phoneIndexesOf`, `emailIndexesOf`), document links verify with either key, `rotateDataKey()` full scan with guarded updates |
| `src/server/password.ts`, `breached.ts`, `login.ts`, `guard.ts`, `policy.ts` | Pepper as argon2 `secret` (`p1:`); breach check at sign-in (1.5 s, fails open) → `passwordBreachedAt` → `passwordChangeReason: 'breached'`; idle 30 min for Staff |
| `src/app/api/users*`, `api-route.ts` | Step-up for `role: admin` invites and `purpose: reset` links; boolean step-up before parsing; `Content-Disposition: attachment` on JSON |
| `src/app/api/customers/search/route.ts`, `validators/customer.ts`, `services/customers.ts` | Phone/email searches by POST; GET refuses them |
| `src/server/overbooking.ts`, `restore-check.ts`, `db-roles.ts`, `users.ts#revokeSessionsForIncident` | Runbook tools behind `npm run db:check-overbookings`, `db:verify-restore`, `db:restore-drill`, `db:roles`, `db:rotate-data-key`, `auth:revoke-sessions` |
| `src/models/AuditLog.ts`, `_shared.ts`, `User.ts`, `AuthSession.ts` | TTL 730 days on `at`; `APPEND_ONLY_MODELS`; `passwordBreachedAt`; `revokedReason: 'incident'` |
| `.github/workflows/ci.yml`, `.gitleaks.toml`, `.semgrepignore` | `permissions: contents: read`; `security` job: npm audit (high), audit signatures, CycloneDX SBOM artifact, gitleaks 8.30.1 (checksum), Semgrep 1.183.0 ERROR |
| `src/server/rate-limit.ts`, `test/mongo.ts` | `setRateLimitClock`, pinned in tests: the B6 throttle test had failed when the run crossed 11:15:00 UTC |
| Docs | `asvs-review.md`, `route-matrix.md`, `monitoring.md`, `database-hardening.md` (incl. drill log), `key-rotation.md`, `runbooks.md`; `security.md` §25, `permissions.md` §4/§6, `api-contract.md` B8 "As built" + §5 #52–#55, `.env.example`, `CLAUDE.md` |

**Found and fixed on the way:**
- Invite, reset, document and wishlist tokens reached the logs through the raw request path.
- An Admin session without a step-up could invite a new Admin or mint another person's reset link.
- Phone numbers and emails travelled in search URLs.
- The local restore drill deadlocked: `execFileSync` stopped the parent draining the in-memory `mongod` log pipes.
- The double-booking check first counted the seed's late-return collision (LEH-001, E3) as a double-booking; now `late_return`.
- `npm audit fix` bumped typescript-eslint 8.72.1 → 8.73.0 (7 moderate dev-only findings → 0).
- `npm run e2e` built in live mode whenever `.env.local` set `NEXT_PUBLIC_API_MODE=live`, and every spec (mock session cookie) landed on /login; `playwright.config.ts` now pins mock mode for its server. Flows 7/7.

**Restore drill (local):** 733 documents in 20 collections. mongodump 0.1 s, mongorestore 2.5 s, verify 0.7 s; identical id fingerprints; every check passed; a wrong key was refused. Report in `.data/restore-drill/2026-11-19.json`.

**Not done here:**
- **Atlas** (no production cluster yet): cluster, network, users, backups and the point-in-time drill. Checklist in database-hardening.md §9.
- **Alerting:** the Vercel log drain and alert rules.
- **Storage:** GuardDuty malware scanning for ID proofs.
- **DNS:** the subdomain review.
- **CI tools:** gitleaks and Semgrep not run locally (downloading their binaries was refused in this session); their first CI run is the check.

**B8 follow-up (2026-11-20, owner): passwords at least 12 characters (D-366).** `PASSWORD_MIN` 8 → 12; fixtures in `password.test.ts` and the design-system specimen updated. ASVS 2.1.1 now Fixed (24 fixed, 3 owner). Verified: typecheck, lint, `npm test` 147/147, `test:server` 406/406.

**Auth follow-up (2026-11-20, owner): bcrypt replaces argon2id (D-368).**
- **Changed:** `@node-rs/argon2` uninstalled, `@node-rs/bcrypt` 2.0.0 installed; `next.config.ts` `serverExternalPackages` swapped. `src/server/password.ts`: `BCRYPT_COST = 12` replaces `ARGON_PARAMS`; NFKC → base64 HMAC-SHA256 under the HKDF pepper key (plain sha256 without a pepper) → bcrypt; `p2:` prefix when peppered; `verifyPassword` refuses any non-bcrypt hash (all argon hashes) without throwing; `needsRehash` uses `parseOptions().cost` and the prefix; exports unchanged, so `login.ts`, `account.ts`, `setup.ts` and the seed are untouched. `src/server/crypto.ts`: `hashSecret`/`verifySecret` (kiosk PIN) use bcrypt cost 12 with `rejectLongPasswords`. Comments in `login.ts`, `kiosk.ts`, `StoreSettings.ts`, `validators/auth.ts`, `.env.example`.
- **Tests:** b1 old-cost upgrade builds a cost-10 bcrypt hash; new b1 tests: `$argon2id$` and `p1:$argon2id$` hashes → 401 `INVALID_CREDENTIALS` and `needsRehash`; an 81-character password does not verify against one sharing its first 72 bytes; a 128-code-unit, 224-byte password round-trips. infra, b2 (PIN hash `$2b$12$`, not in the audit row) and b8 (`p2:$2b$12$`, unpeppered hash upgraded) updated.
- **Timing (M-series Mac):** cost 10 ≈ 54 ms, 11 ≈ 112 ms, 12 ≈ 217 ms per hash; verify the same. The b1 timing test (unknown vs wrong password within 2×) still passes.
- **Docs:** CLAUDE.md stack; security.md §4, §12, settings, B8 rules; data-model.md; runbooks.md; open-questions OQ-B5; api-contract (kiosk exit, difference #9); asvs-review 1.8.2, 2.1.3, 2.4.1–2.4.5, 6.2.2, 6.2.4, pepper row. `frontend-inventory.md`'s pre-B0 dependency snapshot left as history.
- **Verified:** typecheck, lint, build; `npm test` 147/147; `test:server` 408/408; Playwright flows 7/7.
- **Not done:** `npm run db:seed` and a live sign-in / kiosk-exit walk-through: the seed deletes every collection in the local dev database, so the owner runs it. Until then, existing local accounts (argon hashes) can't sign in.

## Go-live (2026-11-23): last mocks, seed, end-to-end tests, deployment, launch checklist

**Prompt:** the owner's go-live prompt (zero mocks, safe seed, Playwright against the real backend, deployment configuration, go-live checklist run). **Owner choices this phase:**
- keep D-343 (no admin two-factor; D-376);
- Vercel Git auto-deploy, with a separate index-sync workflow (D-375).

### 1. Mocks removed (D-369)
- **Services.** Every `src/services/<name>.ts` now exports `live<Name>`. Deleted: `services/config.ts` (`API_MODE`, `isLive`, `anyLive`), `services/lazy.ts` and the whole `services/mock/` folder.
  - `useOnline` always polls `/api/health`.
  - `instrumentation.ts` always validates the env.
  - `orders.email` no longer checks a switch.
- **Auth.** `lib/auth/index.ts` exports `liveAuth`. Deleted: `lib/auth/mock.ts` and `mock-cookie.ts`.
  - `proxy.ts` reads only the Auth.js cookie.
  - `requirePageAuth`/`requireDeviceOrAdmin` always check (they returned early in mock mode).
  - `AccountShell` takes the role from the server.
- **UI.** Deleted: `DemoPairButton`, `components/dev/{DevTools,DevStateSwitcher}`, the login demo-account buttons and the forgot-password dev link.
  - Demo wording replaced in EmailPreview, BookingDetail, InvoicePreview and WishlistModal.
  - InvoicePreview always opens the server PDF.
- **Dev routes.** `/api/dev/wishlists*` and `lib/dev-wishlist-store.ts` deleted. `/api/dev/storage` stays (local S3 stand-in, 404 in production).
- **Kept:** `?state=` screen previews (`lib/dev-state.ts`, off in production builds).
- **Moved:**
  - `fixtures.ts` → `scripts/seed/fixtures.ts` (types renamed `Seed*`);
  - `public/mock/products` → `public/seed/products`;
  - `availability.test.ts` → `src/lib/`;
  - `generate-mock-images.ts` → `generate-seed-images.ts` (no more placeholder module).
- **Removed scripts:** `check:checkout` and `check:bookings` (they drove the mock services; B5 server suites cover them); Puppeteer `scripts/e2e/*.mjs`. `lighthouse.mjs` and `bundle-sizes.mjs` use the sessions saved by the Playwright `auth` project.
- **Guards:**
  - `b8-security` "no mocks ship" test (the deleted paths stay gone; `api/dev` holds only `storage`);
  - CI step "No mocks" (grep).
- **Comments:** stale mentions of mocks in server and lib code rewritten.

### 2. One API client (D-372)
- **`http.ts`:**
  - `send()` + `toFailure()` serve JSON and CSV alike (G-12 closed).
  - Step-up retries once with the same key; a second `STEP_UP_REQUIRED` is thrown.
  - 403 `FORBIDDEN` on POST/PATCH/DELETE fires `tbv:forbidden`. `ForbiddenNotice` in both shells shows "Not allowed: you don't have permission to do that. Ask an admin."
  - 429 reads `details.retryAfterSec`, else `Retry-After` (seconds or an HTTP date). A GET with a wait of 10 s or less is retried once; writes are never retried.
  - `patch` and `delete` accept an Idempotency-Key.
- **`errors.ts`:** `ApiError.isConflict`, `.retryAfterSec`, `fieldErrors()` (400 `VALIDATION_FAILED` or any 422; dotted zod paths, first message wins), `applyFieldErrors()` for react-hook-form, `describeError()`.
- **`hooks/useApiError.ts`:** a toast; on 409 a Reload action (`invalidate(prefix)` + `router.refresh()`). It stays silent for the codes handled app-wide.
- **Wired in:**
  - field errors in `CustomerQuickAdd`, `InviteModal`, `EmailDocumentModal`, `EmailPreview` and the customer Contact edit;
  - `useConflictReload()` in every booking action dialog (not for `BOOKING_CONFLICT`, which those dialogs show themselves);
  - `kiosk.createWishlist(input, { idempotencyKey })`.
- **Tests:** `src/services/http.test.ts`, 9 cases.

### 3. Seed (D-370)
- **`scripts/seed/guard.ts`** checks before connecting, from the raw environment, and again with the connected database's name. It refuses:
  - `NODE_ENV` or `VERCEL_ENV` = production;
  - the users `bv_app`, `bv_migrate` and `bv_reports`;
  - `bridal_vault`;
  - names matching `prod|production|live|main`;
  - any name that doesn't match `dev|development|staging|stage|test|e2e|local|drill`, unless the caller passes `--allow-db=<exact name>`.
- **`--staging`** requires a strong `SEED_PASSWORD`.
- **`.env.example`** uses `bridal_vault_dev`.
- **Tests:** `scripts/seed/guard.test.ts` (6 cases, now in `npm test`).
- **By hand:** production name, `NODE_ENV=production`, `VERCEL_ENV=production`, a `bv_app` URI, `store_prod`, `thebridalvault` and `--staging` without a strong password are all refused. The local `.env.local` database `thebridalvault` must be renamed or confirmed with `--allow-db`.

### 4. Playwright on the real backend (D-371, D-373)
- **Runner.** `scripts/e2e/run.ts` sets up a throwaway run:
  - an in-memory replica set `tbv_e2e` with random `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `HASH_PEPPER`, `CRON_SECRET`, `SETUP_TOKEN`, a seed password and a new password;
  - `__NEXT_PROCESSED_ENV` (`.env*` ignored), with real-service variables stripped;
  - a fresh `.next/e2e`, then `playwright test`.
- **Config.** `playwright.config.ts`: the projects run in order bootstrap → seed → auth → flows | audit (| perf), on 2 workers; `webServer` is `next dev -p 3100`. It refuses to run without the runner. `E2E_BASE` targets staging.
- **Projects:**
  - `bootstrap`: the first admin through `/setup` (a wrong code is refused first); status closed; a second setup gives `SETUP_NOT_AVAILABLE`.
  - `seed`: `scripts/seed.ts --reset`, then waits out the 30 s settings cache.
  - `auth`: staff and admin first sign-ins with the forced password change, sessions saved to `e2e/.auth`; a real kiosk pairing (step-up → code → `/api/devices/pair`), device cookie saved; every screen and API the suite uses visited once to compile.
- **Flows (13):**
  - invite → accept (masked email) → `/pos`; the reused link gives `INVITE_USED`;
  - admin sign-in: wrong password is generic; the right one opens the dashboard; inviting an Admin asks for step-up;
  - rental checkout by keyboard and scanner (whole-number phone search);
  - sale checkout: 201, Idempotency-Key present, order total ₹2,200 paid;
  - double booking: till B's cart, till A books the same days by API, B's F4 gets 409 `BOOKING_CONFLICT`, "No longer available", cart kept, exactly one reserved booking;
  - late return: late fee taken from the deposit (₹6,000), rest refunded, the seed's later-booking collision dialog, booking in cleaning, ledger checked;
  - kiosk: pair by keypad → two items → sent → POS F9 → Open and bill → both lines and the customer, list claimed;
  - invoice PDF: 303 → signed link → `%PDF-`; a forged signature is refused; Download PDF opens the endpoint;
  - staff deactivated mid-session: next page → `/login?reason=session-expired`; signing in again is refused;
  - a revoked session on an open POS shows "Your session has ended";
  - add product by keyboard; missing fields; a real duplicate barcode 409.
- **Audit.** `states.spec.ts` uses `page.route()` stubs: held, 500, rows emptied (numbers zeroed for the dashboard), offline, 409 on save.
- **Every context mutes the dev server's Fast Refresh socket.** Another dev server writing in the same folder made Turbopack send rebuild notices that reloaded pages in a loop. A stale `.next/e2e` cache did the same once, hence the fresh build folder per run.
- **CI job `e2e`** (no secrets) runs `npm run e2e` then `npm run audit` and uploads the report on failure.
- **App bugs the live run found and fixed:**
  - After the first-sign-in password change the page redirected only if the client session had already loaded. `refresh()` now returns the session, and the redirect uses it, falling back to `/`.
  - The customer Contact card had `<p>` notes inside its `<dl>` (axe serious, only with masked live data).

### 5. Deployment (D-374, D-375)
- **`docs/backend/deployment.md`:**
  - environments;
  - every variable per environment;
  - TRUST_PROXY and AUTH_TRUST_HOST;
  - Vercel project settings (bom1, Preview limited to `staging`, protection);
  - indexes on every deploy (additive first);
  - cron;
  - S3 + CloudFront + GuardDuty commands;
  - the release process and rollback;
  - email DNS checks.
- **Host trust in code.** `env.ts` reports `TRUST_PROXY` as a problem in production on Vercel. Removing `trustHost` from `auth.config.ts` was tried and broke sign-in: `Auth()` from `@auth/core` doesn't apply Vercel defaults. It stays, with the reason (requests are built from APP_URL). Server test added.
- **Index sync.** `.github/workflows/migrate.yml` + `.github/actions/db-indexes`: after CI on `main`, staging then production (reviewer); a temporary Atlas access-list entry; dry-run diff; `db:indexes`; entry removed. `db-indexes.ts` refuses a remote URI without `MONGODB_MIGRATE_URI`.
- **`infra/s3/*.json`:** CORS (POST from APP_URL), lifecycle (`tmp/` 1 d, `documents/sent/` 8 d, multipart 1 d), SSE-KMS, Block Public Access, the private policy (TLS only, ID proofs readable only once GuardDuty tags them clean, its own role exempt), the CloudFront OAC policy, and the least-privilege app IAM policy.

### 6. Go-live checklist (D-377)
- **`docs/backend/go-live.md`:**
  - code and CI rows (done);
  - owner rows: Atlas §9, PITR drill, key backup, Vercel, S3, email, DNS, cron, migrate, alerts fired, staging rehearsal;
  - launch day: setup → remove `SETUP_TOKEN`, staff, every admin's own password + ASVS sign-off, settings, kiosk, `go-live:check`, then Released;
  - a run log.
- **`scripts/go-live-check.ts`** (`npm run go-live:check`), read-only:
  - over HTTP: health, setup closed and refused, cron 401, CSRF 403, no CORS, dev routes 404, HSTS, CSP nonce and frame-ancestors, upgrade-insecure-requests, nosniff and DENY, no X-Powered-By, http→https;
  - in the database: active admin, every admin's own password, no seed accounts, no index drift, no overbooking.

### Verification
- **Static and unit:** typecheck, lint, build; `npm test` 162/162.
- **Server:** `test:server` 409/409; matrix regenerated, now without the dev wishlist routes.
- **Scripts:** `check:contrast`, `check:availability`.
- **Playwright:** `npm run e2e` 18/18 on the final code (4.6 min); `npm run audit` 313/313 (5 setup + 308 audit, 11.1 min). The first live audit found the `<dl>` issue and two stub gaps.
- **Data and go-live:** the seed refusals above; local `db:restore-drill` passed (737 documents in 20 collections; dump 154 ms, restore 2.4 s, verify 0.7 s; wrong key refused). `go-live:check --local` on a fresh database after `/api/setup`: every row PASS, except 3 INFO rows that are development-only (https, `/dev/design-system`, upgrade-insecure-requests).
- **Not run here:**
  - the GitHub Actions jobs, since no `gh` is available (gitleaks/Semgrep first run decides);
  - anything against Atlas, Vercel, AWS, Resend or DNS (owner rows);
  - Lighthouse on a production build (staging).


## Storage → Cloudinary (2026-11-23)
Owner request: replace AWS S3 with Cloudinary everywhere files are stored, remove the S3 bucket scripts and add a Cloudinary upload tool (D-378). Not live yet, so no data to migrate.

### What changed
- **`src/server/storage.ts`:** `cloudinaryStore(sdk, creds)` implements `ObjectStore`:
  - mapping: `cloudinaryAsset(bucket, key)`: bucket `public` → type `upload`, `private` → `authenticated`; `.webp` keys → `image` (public ID without `.webp`, format `webp`), others → `raw` (public ID = key);
  - `presignPost`: `{ url: https://api.cloudinary.com/v1_1/<cloud>/raw/upload, fields: { timestamp, public_id, type: authenticated, overwrite: false, api_key, signature } }`, signed with `utils.api_sign_request`;
  - `head`: Admin API `resource` (404 → null); `get`: fetch (public: delivery URL; private: 60-s download link) read to `maxBytes + 1`; `put`: `upload_stream` (overwrite + invalidate); `delete`: `destroy`;
  - `publicUrl`: `https://res.cloudinary.com/<cloud>/image/upload/<key>`; `presignGet`: `utils.private_download_url` with `expires_at` (the download API takes no filename);
  - new `deleteOlderThan(bucket, prefix, ageMs)` in all three stores (Cloudinary: `api.resources` by prefix for raw and image, `delete_resources` in 100s; local: walk + mtime; memory: 0). `localStore(root)` and `localPath(…, base)` take a root for tests. The `cacheControl` put option (S3 only) is gone.
- **Daily cron:** sweeps `tmp/` (1 day) and `documents/sent/` (8 days); errors log `storage.delete_failed` (kind `sweep`), the run carries on; `swept` count in `cron.completed`.
- **Env:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (production-required) replace `AWS_REGION`, `S3_PUBLIC_BUCKET`, `S3_PRIVATE_BUCKET`, `S3_KMS_KEY_ID`, `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `PUBLIC_ASSET_BASE_URL`. `.env.example`, the e2e env scrub list and the B1/B8 production-env tests follow.
- **CSP (`src/proxy.ts`):** `connect-src` + `https://api.cloudinary.com`, `img-src` + `https://res.cloudinary.com` when the cloud name is set. **`next.config.ts`:** remote images only `res.cloudinary.com/<cloud>/image/upload/products/**`.
- **Packages:** `cloudinary@2.11.0` (exact); `@aws-sdk/client-s3`, `s3-presigned-post`, `s3-request-presigner` removed. **`infra/s3/`** (7 JSON files) deleted.
- **CLI:** `scripts/cloudinary-upload.ts` (`npm run cloudinary:upload -- <photo…> [--sku <SKU>]`): per file, size ≤ 5 MB, `sniffImageType`, `reencodeImage`, `put('public', products/<random>.webp)`, prints `file → url`; with `--sku`, appends the images (alt from the file name, primary only if the product had none, ≤ 12 total) with a version guard, audited `product.update` (cron actor, critical), deleting the uploads again if the product changed meanwhile. Exit 1 if any file failed.
- **Comments and docs:** models, server modules, dev storage route, ci.yml; deployment.md §1/§2/§6 rewritten (Cloudinary settings: no unsigned presets, strict transformations, per-environment product environments); go-live.md O5; api-contract §1.4 and B3 notes; data-model, security, asvs-review (12.4.2 now add-on or accepted risk), key-rotation, runbooks, email, gaps, open-questions, frontend-inventory, handoff, CLAUDE.md stack line.

### Verification
- typecheck, lint, `next build` clean.
- `npm test` 162/162; `test:server` 413/413, including the new `storage.server-test.ts` (mapping, upload signature verifies and changes with the public ID, no secret in fields, public URL, download link with `expires_at`, local sweep removes only old files under the prefix). Route matrix regenerated (only the stand-in wording changed).
- `npm run e2e` 18/18 (5.8 min) on the local store.
- CLI on the local store: a PNG stored as `products/<hex>.webp`, a text file named `.jpg` refused, exit 1.
- **Not run:** real Cloudinary (upload, signed links expiring, sweep, CSP in a browser) and `--sku` against a database: go-live O5 on staging.

## Performance pass (2026-12-03/04)

Owner's brief: every page showed its skeleton for a long time. Measured first, one cause per commit. Full write-up: `docs/performance/` (README, baseline, findings, results, explained).

**Tooling.** `PERF_TRACE=1` (off by default): `perf.db` line per database command, `perf.span` for the page sign-in check, `Server-Timing: auth, db (N queries), total` on API answers. `npm run perf:stack` (production build on https://localhost:3443; throwaway replica set with auth behind a TLS proxy adding `--db-latency` ms per round trip; seeds, signs in admin and staff, pairs a kiosk; cookies in `.data/perf/auth`), `npm run perf:pages` (cold loads of 8 pages, 40 ms / 10 Mbit/s: TTFB, first paint, skeleton time, LCP, JS, requests, API calls, DB commands). `scripts/lighthouse.mjs` takes `AUTH_DIR` and adds the dashboard on the mobile model. Atlas measured at 65–84 ms per round trip from the laptop (AWS AP_SOUTH_1).

**Causes found (evidence in findings.md):** client components fetching after hydration (skeleton ~0.35 s even next to the database); session checked ~7× per page load, 2 sequential reads each; `/api/auth/session` fetched twice per load; dashboard ~13 sequential round trips incl. an N+1 over overdue bookings; customer profile 4; COLLSCANs on bookings/orders list sort, collated product name sort, phone `$or` over a partial index, booking tab counts; Zod in every page's first load via `services/customers.ts`; whole project traced into every function (storage.ts dynamic paths); region `bom1` only a dashboard setting.

**Commits:** tooling · one-round-trip `getAuthContext` · first data streamed with the page (D-381) · dashboard reads in parallel + shared settings cache miss · customer ledger in parallel · indexes (`{ createdAt: -1, _id: -1 }` bookings/orders, collated `{ name: 1, _id: 1 }` products, `phoneMatch()` with `$type`, per-status COUNT_SCAN, estimated totals) · Zod off the first load · session from the page to `SessionProvider` · `turbopackIgnore` in storage.ts · `vercel.json` regions · kiosk reveal only for client-arrived cards · `formatInstantStable` (hydration mismatch) · dashboard `<Seeded>` fallback.

**Results (+72 ms db / in region):** dashboard content 1820 → 678 / 685 → 332 ms; inventory 985 → 353 / 671 → 307; product 1386 → 647 / 680 → 319; bookings 1025 → 659 / 632 → 347; customer 1176 → 668 / 625 → 398; POS 879 → 661 / 618 → 591; kiosk 857 → 453 / 612 → 309. Lighthouse: dashboard desktop 95 → 98, mobile 85 → 100 (CLS 0.253 → 0), inventory 97 → 98, kiosk real slow 4G 70 → 97, simulated 100 → 81 (LCP is now a photo, not the search box). API p95 in region ≤ 37 ms; at +72 ms the dashboard is 633 ms. Function size 18.6 → 13.4 MB. /admin first-load JS 465 → 427 KB.

**Kept on purpose:** nonce CSP and dynamic rendering everywhere; the register's held-cart skeleton; no shared cache for the dashboard; LazyMotion not done; full scans of the small catalogue collections (categories, facets, product count).

## Phase WhatsApp: customer messages on WhatsApp (2026-12-04, owner)

**Plan:** `docs/whatsapp/plan.md`. **Owner decisions in planning:** stay on Vercel Hobby with an external scheduler (D-384); remove the thank-you email completely (D-383).

**Meta API checked against the official documentation on 2026-12-04:**
- **Versions:** Graph v27.0, released 2026-11-04. The message send and media upload endpoints were checked.
- **Templates:** template creation with a DOCUMENT `header_handle` (resumable upload); UTILITY re-categorisation rules; supported language codes.
- **Webhooks:** the webhook payloads (statuses with `biz_opaque_callback_data` and pricing; inbound text, button and interactive; `message_template_status_update`), the X-Hub-Signature-256 check, and retries for up to 7 days.
- **Rules and errors:** the error codes; per-message pricing (utility billed inside the service window since 2026-10-01); opt-in policy.
- **Not verified, to confirm on staging:** the document `filename` in a template header; `biz_opaque_callback_data` on template sends; the exact limits on parameter values.

**Built:**
- **Amounts:** `src/lib/billing.ts` (`computeLateFee`, `computeBookingTotals`, `computeOrderTotals`, `formatMoney`, `formatDate`), a façade over `invoiceTotals` and `rental-fees.ts`. Late-fee callers now import it.
- **Phones:** `src/lib/phone.ts` (libphonenumber-js, E.164 with the store country).
- **Notifications library** (`src/lib/notifications/`):
  - constants, the 8 templates, the Meta error classes with plain words, and the scheduling maths.
- **Notifications server** (`src/server/notifications/`):
  - providers: Meta, console, and a test fake;
  - the allowlist;
  - the outbox: `enqueue` in the event transaction, unique dedupe keys;
  - the worker: atomic claim, `preparing`/`calling` phases, unknown-outcome hold (D-385), backoff 1/5/15/60 min × 5;
  - the message builder, using billing.ts over the PDF's own records;
  - PDF upload with media reuse;
  - consent, email fallback, webhook, and staff views.
- **Models:** `Notification`, `WhatsAppInbound` (sealed replies, TTL 365 days), `WhatsAppTemplate`; `Customer.notifications.whatsapp`; `StoreSettings.whatsapp`.
- **Event hooks**, inside the existing transactions:
  - checkout (bills, POS consent);
  - payment;
  - pickup (one message per receipt);
  - the final return (final bill);
  - cancel and void.
  Each route sends after the response (`afterResponse` → `sendDueFor`).
- **Reminders:** `reminders.ts` rewritten (`createDueReminders`; `runDaily` keeps T7a and runs both WhatsApp jobs as a safety net).
- **Routes:** new routes as in the table row, plus `apiRoute` auth `webhook` (HMAC over the raw body) and the `webhook` principal. Four new permissions: `notifications:read`, `notifications:resend`, `notifications:test`, `webhooks:whatsapp`.
- **UI:**
  - the POS consent checkbox at checkout;
  - live WhatsApp status with Resend on the POS confirmation;
  - Email buttons shown only while the fallback is on (POS, invoice page);
  - booking WhatsApp timeline (amounts sent, plain-words failures, Resend, customer replies);
  - customer WhatsApp card;
  - Settings › WhatsApp tab (switches, reminders, quiet hours, cadence, opt-out words, template names, Meta template status, test message);
  - Admin › Messages page (monthly counts by type, including billable; filters);
  - dashboard "Messages that failed";
  - booking history entries.
- **Removed:**
  - customer email sends (booking confirmation, cancellation, the daily email reminders);
  - the thank-you email, its template, sample, tests and `emailSender.reviewUrl`;
  - `SCHEDULED_EMAIL_KINDS`.
  Staff emails are unchanged.
- **Scripts and checks:** `npm run whatsapp:templates` (dry run, submit with a sample PDF through the Resumable Upload API, status); `go-live:check` gains WhatsApp rows.
- **Docs:**
  - new: `docs/whatsapp/{plan,templates,setup-guide}.md`;
  - updated backend docs: api-contract, permissions, data-model, email, deployment §5, monitoring (A12–A14), security §26, go-live O12, key-rotation, runbooks;
  - regenerated: route-matrix (117 handlers);
  - updated: `.env.example`, `.env.production.example`.

**Verification:**
- `npm run typecheck` and `npm run lint` clean.
- `npm test`: 205 pass. New: billing, phone, templates, meta-errors and schedule tests.
- `npm run test:server`: 445 pass, including 20 in `notifications.server-test.ts`. They cover:
  - bill amounts equal the invoice;
  - mixed checkout and a replayed checkout;
  - provider down: checkout still fast, the bill sent after recovery;
  - permanent errors and an unreachable number;
  - parallel drains send once;
  - a timeout is not resent, and a webhook adopts it;
  - Resend double click (one message, then 409);
  - consent and the email fallback;
  - POS consent with a separate number;
  - the consent endpoint;
  - STOP cancels queued messages;
  - the allowlist;
  - payment and pickup messages, and the final bill;
  - reminders at 10:00 store time, once;
  - quiet hours;
  - the overdue cadence and stale drops;
  - webhook signature, forward-only statuses and the handshake;
  - permissions.
- `npm run e2e`: 18 pass. The rental flow now ticks consent and sees "Sent on WhatsApp to the number ending …".
- The matrix diff was reviewed: 13 new handlers only.

