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
| 10 | Concurrency and invariant tests, a11y audit, performance, backups, deploy | — | 4–6 |

Order: 2 → 3 → 5 → 6 → 7. Phase 4 can run alongside 3. Phase 8 needs 3 and 5. Phase 9 needs 5–7.
