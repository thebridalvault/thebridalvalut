# Results (2026-12-04)

Before = [baseline.md](baseline.md) (commit `a6500eb`). After = commit `077a84b`. Same setup: production build, cold loads (empty cache), 40 ms / 10 Mbit/s connection, median of 5. The database round trip is **72 ms** (laptop → Atlas Mumbai) or **2 ms** (the app on Vercel `bom1`, next to Atlas). How to repeat: [README.md](README.md).

## Pages, database +72 ms

| Page | TTFB before → after | Content visible before → after | Skeleton on screen before → after | LCP before → after | API calls from the browser | DB commands |
|---|---|---|---|---|---|---|
| /login | 44 → 44 | 308 → 304 | 0 → 0 | 308 → 304 | 2 → 1 | 0 → 0 |
| /admin (dashboard) | 176 → 106 | **1820 → 678** | **1344 → 336** | 1848 → 688 | 7 → 1 | 51 → 47 |
| /admin/inventory | 176 → 95 | 985 → 353 | 543 → 12 | 456 → 376 | 7 → 1 | 20 → 16 |
| /admin/inventory/[id] | 172 → 94 | 1386 → 647 | 939 → 310 | 1040 → 664 | 8 → 1 | 25 → 21 |
| /admin/bookings | 173 → 106 | 1025 → 659 | 586 → 307 | 452 → 700¹ | 6 → 1 | 19 → 19 |
| /admin/customers/[id] | 171 → 105 | 1176 → 668 | 745 → 306 | 1204 → 684 | 6 → 1 | 21 → 17 |
| /pos | 169 → 98 | 879 → 661 | 449 → 300 | 896 → 668 | 6 → 1 | 13 → 9 |
| /kiosk/catalogue | 89 → 187² | 857 → 453 | 520 → 9 | 344 → 464¹ | 6 → 1 | 8 → 8 |

The one browser call left is the background "are we online?" check (`/api/health`), which doesn't hold anything up.
¹ Before, the largest thing on screen early was a heading or the search box (no rows yet); now it's the real table or product photo, which arrives with the data.
² The kiosk layout now waits for the kiosk settings (one round trip) before sending the page, instead of the tablet asking afterwards. Content still arrives 400 ms sooner.

## Pages, database +2 ms (same region, the intended production setup)

| Page | Content before → after | Skeleton on screen before → after | LCP before → after |
|---|---|---|---|
| /login | 300 → 308 | 7 → 0 | 300 → 308 |
| /admin | 685 → **332** | 391 → **21** | 704 → 336 |
| /admin/inventory | 671 → 307 | 373 → 15 | 312 → 316 |
| /admin/inventory/[id] | 680 → 319 | 388 → 6 | 672 → 324 |
| /admin/bookings | 632 → 347 | 338 → 12 | 308 → 372 |
| /admin/customers/[id] | 625 → 398 | 332 → 23 | 640 → 412 |
| /pos | 618 → 591 | 330 → 267³ | 628 → 604 |
| /kiosk/catalogue | 612 → 309 | 321 → 11 | 300 → 340 |

Next to the database, every page except the register shows its content when it first paints: the skeleton becomes a 6–23 ms flash.
³ The register waits for the cart held in this browser's storage (findings.md B, kept on purpose).

## Pages, `next dev`, database +72 ms (the owner's local setup)

| Page | Content before → after |
|---|---|
| /admin | 2880 → 1254 |
| /admin/inventory | 2321 → 737 |
| /admin/inventory/[id] | 2430 → 719 |
| /admin/bookings | 2119 → 721 |
| /admin/customers/[id] | 2267 → 762 |
| /pos | 1888 → 1624 |
| /kiosk/catalogue | 2133 → 492 |

Measured before the last two commits (time formatting, dashboard fallback). Development mode still ships 1.2–1.5 MB of JavaScript: judge speed on a production build.

## API read endpoints (server time from Server-Timing; after: p50 / p95 of 20 calls)

| Endpoint | Before, +72 ms (one call) | After, +72 ms p50 / p95 | After, same region p50 / p95 | DB commands |
|---|---|---|---|---|
| GET /api/dashboard | 1017 | 581 / 633 | 33 / 37 | 32 |
| GET /api/customers/[id] | 456 | 240 / 258 | 11 / 11 | 8 |
| GET /api/customers/[id]/duplicates | — | 315 / 318 | 14 / 15 | 5 |
| GET /api/bookings | 305 | 243 / 248 | 12 / 13 | 8 |
| GET /api/bookings/counts | — | 162 / 164 | 8 / 9 | 7 |
| GET /api/products/[id]/availability | 382 | 318 / 321 | 14 / 14 | 5 |
| GET /api/settings | 391 | 238 / 239 | 10 / 11 | 5 |
| GET /api/wishlists?status=open | 388 | 316 / 320 | 13 / 14 | 5 |
| GET /api/products, /facets, /categories | 242–253 | 157–159 / 160–164 | 7 / 7–8 | 4 |
| GET /api/kiosk/catalogue | 230 | 236 / 241 | 10 / 11 | 3 |
| GET /api/auth/session | 155 | 79 / 80 | 4 / 5 | 2 |

The sign-in part of every call went from ~150 ms to ~77 ms (one round trip instead of two).

## Lighthouse

| Run | Before | After |
|---|---|---|
| Admin dashboard, desktop | 95 · LCP 1.4 s · CLS 0.062 | **98** · LCP 1.1 s · CLS 0 |
| Admin inventory, desktop | 97 · LCP 1.3 s · CLS 0.012 | **98** · LCP 1.1 s · CLS 0 |
| Admin dashboard, mobile (simulated slow 4G, 4× CPU) | 85 · LCP 0.8 s · CLS **0.253** | **100** · LCP 1.0 s · CLS 0 |
| Kiosk catalogue, real slow 4G (devtools throttling) | 70 · LCP **6.2 s** | **97** · LCP 2.0 s |
| Kiosk catalogue, tablet on Wi-Fi | 99 · LCP 0.2 s⁴ | 99 · LCP 0.9 s |
| Kiosk catalogue, mobile simulated | 100 · LCP 0.8 s⁴ | 81 · LCP 5.1 s⁵ |

⁴ Before, no product was on screen yet: Lighthouse took the search box text as the largest element.
⁵ Lighthouse's *simulated* phone model counts the JavaScript that runs before the photos are revealed; the same page under *real* slow-4G throttling paints its photo at 2.0 s (97). The kiosk is a tablet on store Wi-Fi (99).

## Size

| | Before | After |
|---|---|---|
| /admin first-load JavaScript (gzip, `next analyze`) | 465 KB | 427 KB (Zod moved to on-demand) |
| Server function size (traced files, average of 130) | 1,072 files / 18.6 MB | 667 files / 13.4 MB |

## Targets

| Target | Met? |
|---|---|
| TTFB under 600 ms | Yes: 44–187 ms |
| Useful content under 1.5 s | Yes: ≤ 678 ms at +72 ms, ≤ 398 ms in region |
| Skeleton no longer than 1 s | Yes: ≤ 336 ms at +72 ms, ≤ 23 ms in region (register 267 ms, its saved cart) |
| LCP under 2.5 s | Yes in the browser measurements (≤ 700 ms) and Lighthouse admin and kiosk real slow 4G (≤ 2.0 s); Lighthouse's simulated phone model gives the kiosk 5.1 s (note ⁵) |
| Lighthouse 90+ on admin and kiosk | Admin 98 / 98 / 100. Kiosk 97 (real slow 4G), 99 (Wi-Fi); **81 on the simulated phone model** (note ⁵) |
| Read API p95 under 300 ms | **Yes in region** (≤ 37 ms). **Not at +72 ms**: the dashboard (633) and three endpoints (~320) need 4–8 round trips in a row; each costs 72 ms from far away. Needs the app to run next to the database: Vercel `bom1`, now pinned in `vercel.json` |
| No query scanning a whole collection | Yes for bookings, orders, customers and counts. Kept: categories, product facets and the product count, which are small catalogue collections returned whole (findings.md D) |

## Tests after the changes

All on the final commit:

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 163 / 163 (one new: `formatInstantStable`) |
| `npm run test:server` | 413 / 413, including the security suites: sign-in and sessions (B1), accounts and step-up (B2), permission matrix, CSRF / origin, rate limits, audit rows, least-privilege database user (B8) |
| `npm run e2e` (real backend) | 18 / 18 |
| `npm run audit` (axe, screen states, motion, responsive, screen reader) | 313 / 313 |

The first audit run failed 21 screen-state checks: they force loading, error and empty states by intercepting the browser's API requests, which no longer happen on a first load. A page request with `x-tbv-seed: off` now skips the server-side first data (the screen asks through the browser, as before) and the audit sets it for those checks (D-381). The first e2e run also caught a hydration mismatch (server "PM" vs browser "pm"), fixed with `formatInstantStable`.
