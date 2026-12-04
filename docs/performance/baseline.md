# Baseline (before any change, 2026-12-03)

Commit `a6500eb`, plus the opt-in tracing (`PERF_TRACE=1`, which only adds counters). How to repeat: [README.md](README.md).

## Setup

- **Production build** (`next build` + `next start`) on https://localhost:3443, MongoDB replica set with auth and TLS, seed data (25 products, 47 bookings, 34 customers, 160 orders, 221 payments).
- **Browser:** Playwright Chromium, a fresh context per load (empty cache), 40 ms round trip, 10 Mbit/s down, 5 up, no CPU slow-down. 1366×900 (kiosk 1024×768). Median of 5 cold loads after one warm-up.
- **Database distance:** every database round trip delayed by **72 ms**, the round trip measured from this laptop to the Atlas cluster (`cluster0…mongodb.net`, AWS **AP_SOUTH_1**, Mumbai): `ping` 65–84 ms, `findOne` 68–79 ms, first connection 1,458 ms. Also measured at **2 ms**, standing in for Vercel `bom1` next to the cluster.
- "Content" = when the last skeleton left the screen (`role=status aria-busy` regions and the pulsing placeholders); for a page without one, first paint.

## Pages, production build, database +72 ms

| Page | TTFB | First paint | Content | Skeleton on screen | LCP | JS (KB gz) | Requests | API calls | DB commands | Sign-in check |
|---|---|---|---|---|---|---|---|---|---|---|
| /login | 44 | 308 | 308¹ | 0 | 308 | 294 | 30 | 2 | 0 | — |
| /admin (dashboard) | 176 | 456 | **1820** | **1344** | 1848 | 491 | 63 | 7 | 51 | 157 |
| /admin/inventory | 176 | 456 | 985 | 543 | 456 | 396 | 81 | 7 | 20 | 157 |
| /admin/inventory/[id] | 172 | 448 | 1386 | 939 | 1040 | 415 | 70 | 8 | 25 | 156 |
| /admin/bookings | 173 | 452 | 1025 | 586 | 452 | 387 | 57 | 6 | 19 | 156 |
| /admin/customers/[id] | 171 | 440 | 1176 | 745 | 1204 | 395 | 63 | 6 | 21 | 157 |
| /pos | 169 | 440 | 879 | 449 | 896 | 382 | 47 | 6 | 13 | 157 |
| /kiosk/catalogue | 89 | 344 | 857 | 520 | 344 | 371 | 44 | 6 | 8 | — |

¹ A 13 ms flash of the auth area's loading state; counted as first paint.

## Pages, production build, database +2 ms (same region)

| Page | TTFB | First paint | Content | Skeleton on screen | LCP | DB commands |
|---|---|---|---|---|---|---|
| /login | 44 | 300 | 300 | 7 | 300 | 0 |
| /admin | 44 | 308 | 685 | 391 | 704 | 51 |
| /admin/inventory | 44 | 312 | 671 | 373 | 312 | 20 |
| /admin/inventory/[id] | 44 | 304 | 680 | 388 | 672 | 25 |
| /admin/bookings | 44 | 308 | 632 | 338 | 308 | 19 |
| /admin/customers/[id] | 44 | 304 | 625 | 332 | 640 | 21 |
| /pos | 44 | 296 | 618 | 330 | 628 | 13 |
| /kiosk/catalogue | 44 | 300 | 612 | 321 | 300 | 8 |

Even next to the database, the skeleton stayed ~330–390 ms: the browser had to download ~400 KB of JavaScript before it even asked for the data.

## Pages, `next dev`, database +72 ms (what the owner sees locally against Atlas)

| Page | TTFB | Content | Skeleton on screen | JS (KB gz) |
|---|---|---|---|---|
| /login | 44 | 298 | 11 | 1260 |
| /admin | 253 | **2880** | **2372** | 1675 |
| /admin/inventory | 293 | 2321 | 1686 | 1386 |
| /admin/inventory/[id] | 227 | 2430 | 1961 | 1435 |
| /admin/bookings | 235 | 2119 | 1638 | 1357 |
| /admin/customers/[id] | 279 | 2267 | 1766 | 1372 |
| /pos | 235 | 1888 | 1430 | 1452 |
| /kiosk/catalogue | 210 | 2133 | 1516 | 1461 |

Development mode is 2–3× slower (unminified JavaScript, on-demand compiling): measure on a production build.

## Server time per request (Server-Timing, one traced request, +72 ms)

| Endpoint | Total | Sign-in part | DB commands | Sequential round trips |
|---|---|---|---|---|
| GET /api/dashboard | 1,017 ms | 151 ms | 32 | ~13 after sign-in |
| GET /api/customers/[id] | 456 ms | 152 ms | 8 | 4 after sign-in |
| GET /api/bookings | 305 ms | 152 ms | 8 | 3 |
| GET /api/products/[id]/availability | 382 ms | 152 ms | 5 | 3 |
| GET /api/settings | 391 ms | 237 ms | 6 | 2 |
| GET /api/wishlists?status=open | 388 ms | 153 ms | 5 | 3 |
| GET /api/products, /facets, /categories | 242–253 ms | 158–160 ms | 4 | 1 |
| GET /api/auth/session | 155 ms | — | 2 | 2 |

Every signed-in request spent ~150 ms (two round trips) just checking the session; every page load checked it ~7 times (the page, then each API call, the session endpoint twice).

## Lighthouse (production build, +72 ms)

| Run | Performance | FCP | LCP | TBT | CLS | LCP element |
|---|---|---|---|---|---|---|
| Admin dashboard, desktop | 95 | 0.2 s | 1.4 s | 0 ms | 0.062 | an attention alert |
| Admin inventory, desktop | 97 | 0.3 s | 1.3 s | 0 ms | 0.012 | a table row |
| Admin dashboard, mobile (simulated slow 4G, 4× CPU) | 85 | 0.8 s | 0.8 s | 150 ms | **0.253** | "Pickups and returns" heading |
| Kiosk catalogue, mobile simulated | 100 | 0.8 s | 0.8 s | 70 ms | 0 | the search box text (no products yet) |
| Kiosk catalogue, real slow 4G (devtools throttling) | **70** | 1.8 s | **6.2 s** | 180 ms | 0 | a product photo |
| Kiosk catalogue, tablet on Wi-Fi | 99 | 0.2 s | 0.2 s | 110 ms | 0 | the search box text |

## Bundles (`next analyze`, /admin initial client JS, gzipped estimate)

465 KB initial: Next.js + React 213 KB, motion-dom + framer-motion 70 KB, **zod 34 KB** (not needed on first load), UI components 32 KB, lucide-react 13 KB. Already on demand: recharts 100 KB, react-hook-form 14 KB.

## Database queries per page

The table above lists them (8–51 per page load). Plans: [findings.md](findings.md) §D.
