# Motion audit (Phase 10)

Production build, mock mode, Chromium, 2026-11-14.

**Result: green, with one documented exception:** `docs/design/motion-system.md` is still not in the repo (known gap since Phase 1), so durations were checked against the presets in `src/lib/motion.ts`, the code that implements it. Re-run this audit when the document lands.

## Limits used (D-221)
| Kind | Limit | Source |
|---|---|---|
| Tween (duration-based) | ≤ 600 ms including delay | longest preset: `imageZoom` 0.6 s. UI feedback presets are ≤ 400 ms (`duration.slow`); `pageTransition` 0.28 s |
| Spring | settles ≤ 750 ms | `spring.snappy / soft / bouncy` (FINAL values). Framer Motion hands springs to WAAPI as `linear(…)` keyframes that include the invisible settle tail |
| Infinite loops | listed, not timed | skeleton pulse, spinners |
| Allowed longer | attract slideshow crossfade (1.6 s, 8.6 s per slide, D-171), idle countdown ring | decorative, idle screens only; tagged `data-motion-id` |
| Reduced motion | no transform passes through in-between values; opacity fades allowed | CLAUDE.md: transforms become opacity or instant |

## How it was measured
`e2e/audit/motion.spec.ts` opens every route twice, with `prefers-reduced-motion: reduce` and without, and also drives the places where motion lives (a scan into the POS cart, opening a kiosk card, opening a booking from the list). It records:
- every CSS / WAAPI animation from `document.getAnimations()` (duration + delay, spring or tween), and
- Framer Motion's JS-driven animations as runs of inline-style changes on one element (how long, how many distinct transforms).

68 checks (34 routes × 2 modes). All pass.

## Findings and fixes
| Finding | Where | Fix |
|---|---|---|
| Staggered lists ran 630–710 ms: each item 250 ms, but rows 10–12 started 0.38–0.46 s late | DataTable (all admin and POS lists), kiosk catalogue (12 cards) | stagger only the first 8 rows / cards; the rest appear with the last of them: ≤ 0.59 s (D-217) |
| The handoff check mark drew its stroke (700 ms) even with reduce-motion on (`pathLength` isn't a transform, so `MotionProvider` leaves it) | K-06 | drawn at once under reduce-motion; stroke timings now use `duration.base` |
| Page content was `opacity: 0` in the server HTML until JavaScript faded it in | admin and kiosk templates, auth card | no entrance on a full page load; client navigations still animate (D-218). Also fixes LCP |
| Keys and shortcuts were ignored while a dialog faded out (≈150 ms): motion delayed input on the POS | every dialog, POS shortcuts, scan capture | a closing dialog no longer counts as open (D-220) |
| Card lift and shadow (`cardHover`, spring) settle in ≈650 ms | kiosk cards | within the spring limit; preset unchanged |

Reduce-motion: on all 34 routes nothing moves (0 transform runs). Remaining motion is opacity only (fades, staggered fades, the attract crossfade).

## Dropped frames: kiosk catalogue and POS cart
`npm run perf` (`e2e/perf/frames.spec.ts`): Chromium with a **4× CPU slowdown**, 1280×800. Headless Chrome has no GPU compositing, so these are pessimistic; confirm on the real tablet and till. "Dropped" = frames over 25 ms (at least one frame missed).

| Scenario | Frames | Avg fps | p50 | p95 | Worst | Dropped |
|---|---|---|---|---|---|---|
| Kiosk: scroll the catalogue grid (40 wheel steps) | 135 | 60 | 16.7 ms | 16.8 ms | 33.4 ms | 1 |
| Kiosk: press a card (lift + image zoom) | 73 | 58 | 16.7 ms | 16.8 ms | 50 ms | 1 |
| Kiosk: open the filter drawer | 55 | 58 | 16.7 ms | 16.7 ms | 50.1 ms | 1 |
| POS: scan 8 items into the cart | 180 | 55 | 16.7 ms | 16.8 ms | 233.5 ms | 2 |
| POS: step a quantity 6 times | 83 | 59 | 16.7 ms | 16.8 ms | 50 ms | 1 |
| POS: remove 3 lines (F8, exit animation) | 168 | 59 | 16.7 ms | 16.8 ms | 33.4 ms | 4 |

Scan → line on screen (POS, 4× CPU): median **316 ms** over 8 scans (228–327 ms; the first, 473 ms, loads the product-lookup code). That includes the mock's simulated 80–180 ms network delay, so the app's own share is ≈ 150 ms. The 234 ms frame is that first scan loading the mock service chunk; it doesn't happen in live mode (no mock chunk) and never on later scans.

Verdict: no sustained jank; p95 is one frame in every scenario. The POS never waits for an animation before taking the next key (D-220).

## Re-run
`npm run audit` (motion + everything else) and `npm run perf` (frames; `CPU=6` for a slower device). JSON per route in `e2e/.reports/motion-*.json` and `perf-*.json`.
