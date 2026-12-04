# Findings (2026-12-03/04)

Every item of the investigation, **found** or **not found**, with its evidence. Numbers: production build, database +72 ms unless stated ([baseline.md](baseline.md)). Fixes and their measured effect: [results.md](results.md).

## A. Leftovers and environment

| Item | Verdict | Evidence |
|---|---|---|
| Mock services, artificial delays | **Not found** | `grep` for `simulateDelay`, `sleep(`, `delay(`, `mockDelay` in `src`: only `sleep(SUCCESS_PAUSE_MS)` in the login, setup, invite and reset forms (a deliberate pause after a successful submit, not on page load). `src/services/http.ts` `wait()` is the 429 retry. All services call the route handlers (D-369). |
| Measured in dev mode only | **Found** (the owner's local view) | `next dev` against Atlas: content 1.9–2.9 s, 1.3–1.7 MB JavaScript, vs 0.9–1.8 s and ~0.4 MB in production. `.env.local` points at Atlas, so local testing showed the worst case. |
| Database far from the server | **Found, depends on where it runs** | Atlas reports `region: AP_SOUTH_1` (AWS Mumbai). From this laptop one round trip is 65–84 ms. deployment.md asks for Vercel `bom1` (Mumbai), but only as a dashboard setting; `vercel.json` didn't pin it and Vercel's default is `iad1` (Washington, ~200 ms from Mumbai). At 2 ms (same region) the same pages were 0.6–0.7 s; at 72 ms, 0.9–1.8 s. |
| Connection per request | **Not found** | `src/server/db.ts` caches one connection on `globalThis` (D-236). First connection costs 1,458 ms (TLS + SRV + auth): paid once per server instance (a cold start). |
| `autoIndex` on startup | **Not found** | `autoIndex: !production`; production builds indexes with `npm run db:indexes`. |
| Cold-start size | **Found** | Every function traced ~1,070 files / 18.6 MB (the dashboard 1,599), including `src/app`, `docs/screenshots`, `public/seed` and `.data`: the dev-only local file store builds paths from `process.cwd()` (7 build warnings "Dynamic filesystem access causes tracing of the whole project"). |

## B. Data loading pattern

| Item | Verdict | Evidence |
|---|---|---|
| Client components fetching after load | **Found (the main cause)** | Every screen was a client component calling `useQuery` after hydration: HTML → skeleton → ~400 KB JavaScript → `/api/*` → content. Even at 2 ms the skeleton lasted 330–390 ms, nearly all of it waiting for JavaScript. |
| Server components calling own API over HTTP | **Not found** | Pages only called `requirePageAuth`. |
| Waterfalls (sequential independent awaits) | **Found** | `/api/dashboard`: ~13 sequential round trips (settings → 7 lists → summaries → money KPIs → one collision check per overdue booking → fully booked products). `/api/customers/[id]`: 4 (customer → bookings/orders → payments/returns → staff names). Sign-in: 2 (session, then user). |
| One Suspense / loading.tsx around the whole page | **Found** | Each route's `loading.tsx` is a full-page skeleton; the admin one is the dashboard's, so every admin route first flashes "Loading dashboard". After the first fix (data with the HTML) the dashboard waited whole for its slowest read: Lighthouse mobile LCP 0.8 → 4.5 s, fixed by the screen-as-fallback change. |
| SessionProvider waiting for `/api/auth/session` | **Found** | Called **twice** per page load (mount effect and navigation effect both ran on mount), 2 queries each. Admin-only UI (`RoleGate`, admin navigation) appeared only after it answered: part of the mobile CLS 0.253. |
| Zustand persist hydration gate | **Found, kept** | `/pos` shows `RegisterSkeleton` until `usePosCart` reads the held cart from `localStorage`. The cart lives only in the browser, so the server can't render it; showing an empty cart first would risk a wrong sale. Production, same region: 260 ms. |
| Unnecessary `'use client'` on layouts | **Not found** | Layouts are server components; shells are client components by need (navigation state, shortcuts). |

## C. Auth and middleware cost

| Item | Verdict | Evidence |
|---|---|---|
| Session checked several times per request | **Partly** | Within one page render `currentContext()` is already `cache()`d (layout + page share it). But each page load also made 5–8 API calls, each re-checking the session (~150 ms each), plus `/api/auth/session` twice. |
| Session and user lookups sequential | **Found** | `getAuthContext`: `AuthSession.findOne` then `User.findById`: 2 round trips (`auth;dur=150` in every Server-Timing). Both use `.lean()` and a projection already. |
| Writes on every request | **Not found** | `lastSeenAt` is written at most every 5 minutes per session (`LAST_SEEN_THROTTLE_MS`), and background polls don't write. Audit rows are only written for writes and refusals. Rate limits are only on routes that declare them (no GET on a page load). Kiosk `lastSeenAt`: also 5-minute throttle. |
| Proxy matcher too broad | **Not found** | Already skips `api/`, `_next/`, files with an extension, `offline`, `maintenance`, `dev/`. It decrypts the cookie only (no database): `/login` TTFB 44 ms equals the 40 ms network round trip. Prefetches still pass through it; that costs well under a millisecond, and skipping them would also skip maintenance mode and the CSP header, so it stays. |
| Nonce CSP forcing dynamic rendering | **Found, kept** | `export const dynamic = 'force-dynamic'` in the root layout (D-260). The only fully public pages are `/login` and the other auth screens; their server time is negligible (TTFB = network round trip), so static rendering would gain nothing measurable and would need a different CSP for them. Decision: keep the nonce CSP everywhere. |

## D. Database queries

All commands of all eight pages were captured with the MongoDB profiler (`profile: 2`) and grouped by shape.

| Item | Verdict | Evidence |
|---|---|---|
| Missing index (COLLSCAN) | **Found** | Bookings list `sort { createdAt: -1, _id: -1 }`: COLLSCAN + in-memory SORT (only `{ createdAt: -1 }` existed). Orders list: same. Inventory list sorts by name with collation en/2: the plain `{ name: 1 }` index can't serve a collated sort. Customer duplicates / phone search / duplicate-phone check: `$or` over `phoneIndex`, whose unique index is partial (`$type: 'string'`); without repeating `$type` in the query the whole `$or` was a COLLSCAN (explain: COLLSCAN, 34 of 34 examined → with `$type`: 3 IXSCANs, 0 examined). Booking tab counts: `$group` over every booking. Unfiltered list totals: `countDocuments({})` scans. |
| Whole-collection reads kept on purpose | **Found, accepted** | `categories` (all categories, 8 rows), product facets (`distinct` over the catalogue), a `findOne({})` with limit 1. The catalogue is small (hundreds of products) and these return the whole set by design. |
| N+1 queries | **Found (once)** | `getDashboard`: `for (const b of overdue) await collisionsFor(b)`, 2 queries per overdue booking, one after another. Elsewhere lists load related rows with `$in` (`summarizeBookings`, `loadLedger`, `customersById`). |
| Missing pagination / projections / `.lean()` | **Not found** | Lists are paged (`skip`/`limit`, page sizes 8–24); read paths use `.lean()`; summaries project payments. |
| Aggregations on every view | **Found, mitigated** | The dashboard's KPIs run per view (and every 60 s while open). After parallelising they take ~6 round trips (13 before); with the server next to the database, 33 ms p50. A shared cache would show figures up to N seconds old to people who just recorded a pickup, so it was not added. |
| Regex / `$text` without index | **Not found on page loads** | Name searches use an anchored-free regex (`$regex`, `i`) only when the user types; not part of these page loads. |
| Settings read twice at once | **Found** | `getStoreSettings` is cached for 30 s per instance, but two callers that missed together each read it (the dashboard read `storesettings` twice in the same millisecond). |

## E. Frontend weight

| Item | Verdict | Evidence |
|---|---|---|
| Server-only or unneeded libraries in the client | **Found** | Zod (34 KB gz) in every page's first load: `src/services/customers.ts` imported `isContactQuery` from the Zod validators (D-92 says keep them out). |
| Framer Motion loaded fully | **Found, not changed** | motion-dom + framer-motion ≈ 70 KB gz. `LazyMotion` + `m.*` would need every animated component changed and `domMax` for the shell's `layoutId`, for perhaps 25–30 KB; with data now in the HTML, JavaScript no longer decides when content appears. Recommended later, not done. |
| Chart / PDF / barcode / QR libraries on pages that don't use them | **Not found** | recharts (100 KB) and react-hook-form are on-demand chunks; PDF rendering is server-only (`serverExternalPackages`). |
| Heavy components not lazy | **Not found** | Drawers, dialogs, tabs and charts use `lazyComponent` (D-94). The "extra" scripts after the change (~140 KB at ~840 ms on the product page) are those lazy chunks being preloaded after the content is visible. |
| Images | **Partly** | `next/image` everywhere with `sizes`; the first 4 kiosk cards have `priority`. Found: the kiosk catalogue's staggered reveal starts cards at opacity 0, which hid server-rendered cards until JavaScript ran (real slow 4G LCP 6.2 s). |
| Fonts | **Not found** | `next/font` (self-hosted, `display: swap`): Inter variable + Cormorant Garamond 400/500/600 normal and italic. Six display files is generous but they load only where the display face is used. |
| Entrance animations delaying content | **Found (kiosk)** | See Images. The page transition wrapper renders `opacity: 1` on the server (no delay). |

## F. Caching

| Item | Verdict | Evidence |
|---|---|---|
| Everything no-store / force-dynamic | **Found, mostly by design** | API answers are `no-store` except `/api/settings/public` (60 s). Personal and permission-dependent data must not be shared. |
| No per-request deduplication | **Not found** | `requirePageAuth` uses React `cache()`. |
| No short server cache for shared data | **Not found** | Store settings: 30 s per-instance cache (now also shared between concurrent misses). The kiosk catalogue is cheap (3 commands, 10 ms in region) and changes with every stock edit, so no extra cache. |
