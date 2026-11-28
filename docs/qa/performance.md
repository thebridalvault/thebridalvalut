# Performance (Phase 10)

Production build (`next build`, Turbopack, React Compiler), `next start`, mock mode, 2026-11-14.

**Result: green on admin; kiosk green on its real profile, with one documented exception** (Lighthouse's slow-4G phone model, below).

## Lighthouse (`node scripts/lighthouse.mjs`)
Lighthouse 13.6.0, Chromium, signed in by cookie (Playwright opens the browser with the cookies; Lighthouse attaches to it).

| Page | Profile | Performance | Accessibility | Best practices | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| Admin dashboard `/admin` | desktop preset | **96** | 100 | 100 | 0.2 s | 1.3 s | 0 ms | 0.061 |
| Admin inventory `/admin/inventory` | desktop preset | **100** | 100 | 100 | 0.2 s | 0.2 s | 0 ms | 0.036 |
| Kiosk catalogue | tablet 1024×768 on store Wi-Fi (40 ms RTT, 10 Mbit/s, 4× CPU) | **100** | 95 | 100 | 0.2 s | 1.0 s | 50 ms | 0 |
| Kiosk catalogue | Lighthouse mobile model (simulated slow 4G: 150 ms RTT, 1.6 Mbit/s, 4× CPU) | 84 | 95 | 100 | 0.8 s | 4.5 s | 90 ms | 0 |
| Kiosk catalogue | the same slow-4G profile applied for real (devtools throttling) | 76 | 95 | 100 | 1.6 s | 5.3 s | 50 ms | 0 |

Fixed on the way:
- **Server HTML was invisible until JavaScript ran.** The admin and kiosk page templates (and the auth card) rendered `opacity: 0` and faded in after hydration, so nothing counted as painted until all JS loaded. Now a full page load shows the server HTML at once; client navigations still animate (D-218).
- **Dashboard layout shift** (CLS 0.142): the revenue KPI card popped in after the session loaded and pushed every card along. Gated parts of proxy-protected screens now render while the session loads (D-224). CLS 0.061.
- A first measurement used `--extra-headers` for the cookies; the mocks read cookies in the browser, so Lighthouse had scored an error screen. The script now sets real cookies.

**Exception: kiosk on slow 4G.** The 90+ target is met on the profile the kiosk actually runs on (a tablet on store Wi-Fi): 100. On Lighthouse's phone-on-slow-4G model it scores 84 (simulated) / 76 (real throttling). Measured under that throttling: the search bar paints at 0.8 s; the largest element is the first product photo at ≈3.4–5.3 s, because the catalogue data is fetched by JavaScript after hydration (in mock mode the "API" itself runs in the browser). The fix belongs to live mode: **server-render page 1 of the catalogue** so the photos are in the HTML and the `priority` images are preloaded (handoff §7, step 6). Expected effect: LCP ≈ FCP + one image fetch.

## JavaScript per route group (`node scripts/bundle-sizes.mjs`)
Turbopack's build output has no per-route sizes, so the script loads each route cold and counts the JS the browser actually downloads (gzip on the wire), split into the mock layer (never shipped in live mode), the zod chunk, and the app.

| Group | Route | JS files | gzip total | of which mock | zod | app |
|---|---|---|---|---|---|---|
| auth | `/login` | 21 | 298 KB | 0 | 46 KB | 252 KB |
| admin | `/admin` | 36 | 523 KB | 15 KB | 30 KB | 477 KB |
| admin | `/admin/inventory` | 35 | 432 KB | 20 KB | 30 KB | 382 KB |
| admin | `/admin/inventory/new` | 39 | 467 KB | 37 KB | 46 KB | 384 KB |
| admin | `/admin/bookings` | 35 | 425 KB | 15 KB | 30 KB | 379 KB |
| admin | `/admin/reports` | 38 | 531 KB | 15 KB | 30 KB | 485 KB |
| admin | `/admin/settings` | 41 | 479 KB | 15 KB | 46 KB | 418 KB |
| pos | `/pos` | 27 | 372 KB | 15 KB | 30 KB | 326 KB |
| pos | `/pos/bookings` | 26 | 352 KB | 15 KB | 30 KB | 306 KB |
| kiosk | `/kiosk` | 29 | 385 KB | 15 KB | 30 KB | 339 KB |
| kiosk | `/kiosk/catalogue` | 29 | 385 KB | 15 KB | 30 KB | 339 KB |

Reading it:
- Most of "app" is the framework every route shares: React DOM (≈200 KB raw), the Next router (≈155 KB raw), Framer Motion (≈180 KB raw), Radix Dialog, SWR, Zustand, lucide icons. Route code itself is small.
- `/admin` and `/admin/reports` are the largest because the revenue chart (recharts) is on screen, so its lazy chunk loads during page load.
- In mock mode zod loads with the mock services on every route. In live mode it no longer loads on the kiosk or the register's first load: kiosk constants moved to a zod-free module and the POS loads its checkout schema in the background (D-215; closes the Phase 9b known issue "/pos ships zod"). Admin forms and login keep zod (they validate with it).

## Checklist
| Item | Status |
|---|---|
| `next/image` everywhere | ✅ All product and kiosk photos use `ProductImage` / `ImageGallery` / `KioskGallery` (next/image, `sizes`, `priority` above the fold, blur placeholders). The last two `<img>` tags (booking condition photos, private signed URLs) and the dev design-system specimen now use `next/image` (`unoptimized` for private files). No `<img>` left in `src`. **Live:** add the product-image CDN host to `images.remotePatterns` in `next.config.ts` (handoff §6). |
| Route-level code splitting | ✅ App Router splits per route; heavy or rare UI is `lazyComponent` (dialogs, drawers, the revenue chart, report panels, barcode preview, the kiosk product layer and wishlist drawer); mock services and mock auth load lazily (D-92); every route has a `loading.tsx` (D-96). |
| Unused dependencies | ✅ none. Every dependency is imported (`babel-plugin-react-compiler` via `reactCompiler`, `autoprefixer`/`postcss` via `postcss.config.mjs`). New dev dependencies are test-only: `@playwright/test`, `@axe-core/playwright`, `@testing-library/react`, `@testing-library/dom`, `@happy-dom/global-registrator`. |
| Bundle size per route group | ✅ measured above. Next lever, the owner's call: `LazyMotion` + `m` components (≈25 KB gzip off every route). |
| Lighthouse 90+ admin | ✅ 96 / 100 (96–97 across runs) |
| Lighthouse 90+ kiosk catalogue | ✅ 100 on store Wi-Fi; exception on slow 4G (above) |
| Dropped frames | see [motion-audit.md](motion-audit.md): kiosk scroll p95 16.8 ms at 4× CPU, POS cart p95 16.8 ms |

## Re-run
```
npm run build && npx next start -p 3100
node scripts/lighthouse.mjs http://localhost:3100
node scripts/bundle-sizes.mjs http://localhost:3100
npm run perf
```
