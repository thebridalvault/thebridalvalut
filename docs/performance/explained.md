# Why The Bridal Vault was slow, and what changed

A plain-language report. The numbers come from [baseline.md](baseline.md) (before) and [results.md](results.md) (after). Every number was measured, not guessed.

**In one sentence:** each page used to arrive empty, then download its code, then go and ask for its data, checking who you are again and again along the way. Now the server sends each page with its data already inside, checks who you are once, and asks the database fewer, faster questions.

**The headline (database 72 ms away, as from this laptop):** the dashboard showed its grey "loading" boxes for **1.3 seconds**; now **0.3 seconds**. Its content appeared after **1.8 s**; now **0.7 s**. When the app runs next to the database (how it's meant to be deployed), most pages show their content the moment they appear, with no loading boxes at all.

## Words used in this report

- **Server**: the computer that runs the app's code and talks to the database (Vercel, in production).
- **Database**: where everything is stored (MongoDB Atlas, in Mumbai).
- **Round trip**: one question sent from the server to the database and the answer coming back. From this laptop it takes about 72 milliseconds (ms, thousandths of a second). From a server in the same city, about 1–2 ms.
- **Skeleton**: the grey placeholder boxes a page shows while it waits for data.
- **JavaScript (JS)**: the code the browser downloads to make the page work (buttons, forms).
- **Hydration**: the moment the browser has downloaded and run that code, so the page becomes interactive.
- **API**: the app's own web addresses (`/api/...`) that hand out data.
- **Production build**: the optimised version of the app that real users get. **Dev mode** (`npm run dev`) is the slow, unoptimised version for programming.
- **Index**: like the index at the back of a book. Without one, the database reads every page to find what you asked for.

## 1. Why the website was slow

### Cause 1: Pages arrived empty and only then asked for their data (the biggest one)

Every page was sent to the browser as an empty frame with skeletons. The browser then had to download about 400 KB of code, run it, and only *then* ask the API for the data. So the steps happened one after another: page → code → ask → wait → show.

*Everyday comparison:* a restaurant that brings you an empty plate, then hands you the recipe, and only after you've read it does the kitchen start cooking. Even with the kitchen next door (database in the same city), the skeleton stayed for about 0.35 seconds on every page.

### Cause 2: "Who are you?" was asked over and over, in two steps each time

On every page load the app checked your sign-in about seven times: once for the page, then again for each of the 5–8 data requests, plus a separate session check that ran twice by mistake. Each check asked the database two questions *one after the other* (first "is this session valid?", then "who is this user?"). With the database 72 ms away, every check cost about 150 ms.

*Everyday comparison:* a shop assistant who asks for your ID at the door, then again at every shelf. And each time they read your card, walk to the back office to look you up, come back, and only then walk to the back office again to check your membership.

### Cause 3: Waterfalls in the dashboard

A **waterfall** is when a program waits for one answer before asking the next question, even when the questions don't depend on each other. The dashboard asked the database about 13 rounds of questions in a row: settings, then bookings, then summaries, then money, then *one overdue booking at a time*, then fully booked products. 13 × 72 ms ≈ 1 second.

*Everyday comparison:* waiting for one shop to finish before walking to the next, instead of sending friends to every shop at once.

### Cause 4: Some database questions had no index

Four kinds of questions made the database read every record, like searching a book without its index:
- the bookings and orders lists (sorted newest first: there was an index for the date but not for "date, then ID");
- the inventory list (sorted by name, ignoring upper and lower case: the existing index didn't ignore case, so it couldn't be used);
- finding a customer by phone number, and spotting duplicate customers: one small detail missing from the question stopped the database from using the phone index;
- the booking tab counts (it grouped every booking, every time).

With today's small amount of data this costs little, but these get slower every month as bookings pile up.

### Cause 5: Extra code downloaded on every page

A code library for checking forms (Zod, 34 KB) was downloaded on every page, even ones with no form, because one tiny helper function lived in the same file.

*Everyday comparison:* carrying the whole toolbox to change a light bulb because the screwdriver was in it.

### Cause 6: Server functions packed with files they don't need

A piece of code that's only used on a developer's computer (a local stand-in for photo storage) confused the build tool, so every server function was packed with the whole project, including documents and screenshots: about 18.6 MB each instead of 13.4 MB. Bigger functions take longer to start the first time after a quiet period (a **cold start**).

### Cause 7: Where the server runs

The database is in Mumbai. The deployment guide says the server must run in Vercel's Mumbai region (`bom1`), but that was only a setting in the Vercel dashboard, not written in the code. Vercel's default region is Washington, about 200 ms away from Mumbai, which would make every database question about 100 times slower than in Mumbai.

### Not a cause (checked and ruled out)

No fake delays or test data were left in the code. The database connection is reused, not reopened for each request. The page router (the code that decides where you go when you're signed out) is cheap. Charts and other heavy parts already load only when needed. Fonts and images are set up correctly.

## 2. What I changed

Each change is its own commit, so it can be reviewed or undone on its own.

| # | Change | Files | What it does now | Why it helps | Measured |
|---|---|---|---|---|---|
| 1 | **Pages come with their data** | `src/server/page-data.ts`, `src/components/QuerySeed.tsx`, `src/lib/query-keys.ts`, `src/hooks/useQuery.ts`, `useInfiniteList.ts`, the pages and layouts of admin, POS and kiosk | While the server builds a page, it already runs the same data requests the screen would have made, in the same process (no trip over the internet, same security checks), and sends the answers inside the page. If a request fails, the screen falls back to asking as before. | Removes "download code, then ask, then wait". | Inventory content 985 → 353 ms, product 1386 → 647, customer 1176 → 668; next to the database most skeletons drop to 6–23 ms |
| 2 | **Sign-in checked in one step** | `src/server/guard.ts` | The session and the user are looked up at the same time instead of one after the other. Same checks, same rules. | Every page and data request saves one round trip. | ~150 → ~77 ms per check (+72 ms setup) |
| 3 | **Session handed over by the page** | `src/server/page-auth.ts`, `src/app/layout.tsx`, `src/components/auth/SessionProvider.tsx` | The page passes the sign-in it already checked to the browser; the duplicate session request is gone. The 30-second re-check stays. | Fewer requests; admin-only menus show immediately instead of popping in. | Session requests per page 2 → 0; Lighthouse "layout shift" on mobile 0.253 → 0 |
| 4 | **Dashboard asks its questions together** | `src/server/dashboard.ts`, `src/server/settings.ts` | Independent questions are sent at once; overdue bookings are checked all together, not one by one. | ~13 rounds → ~6. | Dashboard API 1017 → 581 ms (+72 ms); 33 ms in region |
| 5 | **Customer page asks together** | `src/server/customers.ts` | The customer's bookings and orders load alongside the customer. | 4 rounds → 2. | 456 → 240 ms (+72 ms) |
| 6 | **Indexes** | `src/models/Booking.ts`, `Order.ts`, `Product.ts`, `src/server/customers.ts`, `src/server/booking-views.ts` | New or corrected indexes for the list orders; phone lookups now use their index; tab counts use the index; unfiltered totals use the stored count. | No more reading every booking or customer to answer these. | Phone duplicate check: reads 34 of 34 customers → 0; all list sorts use an index |
| 7 | **Less code per page** | `src/lib/customer-constants.ts`, `src/services/customers.ts` | The tiny helper moved out of the form-checking file. | Every page downloads 38 KB less. | /admin first load 465 → 427 KB |
| 8 | **Smaller server functions** | `src/server/storage.ts` | Tells the build tool to ignore the developer-only file paths. | Faster cold starts on Vercel. | 18.6 → 13.4 MB per function |
| 9 | **Server region written down** | `vercel.json`, `docs/backend/deployment.md` | The Mumbai region is now part of the code. | Can't end up in Washington by accident. | (Needs a deploy to take effect.) |
| 10 | **Kiosk cards show at once** | `src/components/kiosk/Catalogue.tsx` | When the catalogue arrives with the page, cards are shown straight away instead of waiting invisible for the fade-in animation. The fade-in still plays when coming from the welcome screen. | Photos appear sooner on slow connections. | Kiosk on slow 4G: largest content 6.2 → 2.0 s, Lighthouse 70 → 97 |
| 11 | **Times look the same everywhere** | `src/lib/dates.ts`, `src/components/settings/StoreProvider.tsx` | Times are formatted identically by the server and the browser ("2:09 pm"). | Without it, the page was redrawn after loading (a "hydration mismatch"). | 0 mismatch errors on all pages |
| 12 | **Dashboard shows its own outline while loading** | `src/components/QuerySeed.tsx`, `src/app/(admin)/admin/page.tsx` | Title and card frames appear at once; each card fills in. | Phones see the page take shape immediately. | Lighthouse mobile 85 → 100 |
| — | **Measuring tools** | `scripts/perf/*`, `PERF_TRACE` in `src/server/*` | `npm run perf:stack` / `perf:pages` repeat every measurement; `PERF_TRACE=1` shows where server time goes. Off unless switched on. | So the next slowdown can be found in minutes. | — |

Nothing was weakened: every page and every data request still checks the session against the database; permissions, CSRF protection, rate limits and audit logging are unchanged. All checks pass: 413 server tests (including the security tests), 163 unit tests, 18 end-to-end flows and 313 release-audit checks.

One side effect for testers: the release audit forces "loading", "error" and "empty" screens by tampering with the browser's data requests, which a first load no longer makes. A page opened with the header `x-tbv-seed: off` behaves exactly as before (the browser asks for the data), and the audit now sends it.

## 3. Before and after

Time until the page's real content is visible, in milliseconds (production build, empty browser cache).

| Page | Before (db 72 ms away) | After (db 72 ms away) | Before (db next door) | After (db next door) |
|---|---|---|---|---|
| Sign in | 308 | 304 | 300 | 308 |
| Admin dashboard | **1820** | **678** | 685 | 332 |
| Inventory | 985 | 353 | 671 | 307 |
| Product page | 1386 | 647 | 680 | 319 |
| Bookings | 1025 | 659 | 632 | 347 |
| Customer page | 1176 | 668 | 625 | 398 |
| POS register | 879 | 661 | 618 | 591 |
| Kiosk catalogue | 857 | 453 | 612 | 309 |

How long the grey skeleton stayed on screen: dashboard 1344 → 336 ms, product page 939 → 310, customer 745 → 306, inventory 543 → 12, kiosk 520 → 9 (db 72 ms away); next door, 330–390 ms → under 25 ms on every page except the register.

## 4. What you should keep doing

- [ ] **Test speed on a production build** (`npm run perf:stack`, then `npm run perf:pages`), never with `npm run dev`. Dev mode is 2–3 times slower and will always look bad.
- [ ] **Keep the server next to the database.** If the database ever moves, move the Vercel region (`vercel.json`) with it.
- [ ] **When a new screen needs data on load, send it with the page**: add its first requests to the page with `routeJson()` and `<QuerySeed>`, using the same cache key the screen uses (`src/lib/query-keys.ts`).
- [ ] **Ask the database questions together** when they don't depend on each other (`Promise.all`). Never `await` inside a loop over rows; load them all at once with `$in`.
- [ ] **Every new filter or sort needs an index**, and if the query uses a collation or the index is partial, the index and the query must match. Check with `explain('executionStats')`: you want `IXSCAN`, never `COLLSCAN` on bookings, orders, payments or customers.
- [ ] **Keep heavy libraries out of shared files.** If a screen imports something "just for one function", check it doesn't drag a library (Zod, charts, PDFs) into every page (`npx next analyze`).
- [ ] **Format dates and numbers the same on server and browser.** Use the store helpers (`useStore().instant`, `day`, `money`); a mismatch makes React redraw the page.
- [ ] **Run `npm run test:all` and the performance check before a release**, and compare with [results.md](results.md).

## 5. Things that need your decision

1. **Confirm the live server runs in Mumbai (`bom1`).** I pinned it in `vercel.json`; it takes effect at the next deploy. Please check in Vercel › Settings › Functions that the current production deployment shows `bom1`. If it currently shows `iad1` (Washington), this one change is the biggest win available: every database question goes from about 200 ms to about 1–2 ms, which is the difference between the "72 ms away" and "next door" columns above, only larger.
2. **Upgrade the Atlas cluster when you can** (already on your list, D-380). The free/Flex tier has shared, throttled resources; a dedicated M10 in the same region gives steadier response times and lets the app use the safer `bv_app` database user.
3. **Optional later work (not done, small gains):** load the animation library in a lighter way (`LazyMotion`, about 25–30 KB less code per page, but it touches every animated component), and give the dashboard a short shared cache (would show figures up to a minute old right after someone records a pickup; I didn't do it because it changes what staff see).
4. **The kiosk's "simulated phone" Lighthouse score is 81.** The real slow-4G test gives 97 and the store Wi-Fi tablet 99. Lighthouse's phone *model* estimates instead of measuring, and it charges the page for code that runs while the photos are being swapped in. I recommend accepting it: the kiosk is a tablet on store Wi-Fi, and I found no change that would raise the estimate without changing how the catalogue appears.

One more thing, unrelated to speed: `.env.local` on this computer contains two database passwords written as plain notes at the bottom. It isn't committed to git, but it's worth moving those notes to a password manager.
