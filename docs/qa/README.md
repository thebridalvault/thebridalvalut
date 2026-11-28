# QA (Phase 10: release quality)

Checklists for the frontend release, run on a production build in mock mode on 2026-11-14. Each file says what was checked, how, what was found and fixed, and any documented exception.

**Go-live (2026-11-23):** the mocks are gone (D-369). `npm run e2e` and `npm run audit` now run against the real backend: an in-memory database seeded by `scripts/seed.ts`, real sign-ins, `next dev` (D-371). Screen states are produced by network stubs in the test (D-373). The live re-run found and fixed one serious axe issue: the customer Contact card had notes inside its `<dl>`, which only shows with masked contact details. Results: [docs/backend/go-live.md](../backend/go-live.md) §4. Performance numbers below are still the mock-mode ones; re-measure on staging (deployment.md §7).

| Checklist | Status | Exceptions |
|---|---|---|
| [state-audit.md](state-audit.md): loading, empty, error, offline, permission, conflict on all 44 screens | ✅ green | not-built screens (AD-07, AD-10, K-01 code entry, P-04 route) are open items, not audit failures |
| [accessibility.md](accessibility.md): axe on every route, keyboard-only core flows, screen-reader checks | ✅ green | kiosk zoom lock (D-180, D-222); manual VoiceOver/NVDA pass before go-live |
| [motion-audit.md](motion-audit.md): reduce-motion, durations, dropped frames | ✅ green | `motion-system.md` missing: checked against `src/lib/motion.ts` (D-221) |
| [responsive.md](responsive.md): admin 1440/1024/768, POS 1280/1024, kiosk 1024×768/768×1024, auth 375 | ✅ green | — |
| [performance.md](performance.md): next/image, code splitting, dependencies, bundle sizes, Lighthouse | ✅ green | kiosk on Lighthouse's slow-4G model (84) until the live catalogue server-renders page 1; 100 on store Wi-Fi (D-227) |
| [consistency.md](consistency.md): copy, labels, formats, icons, spacing, focus order | ✅ green | — |
| Error pages: 404, 500, offline, maintenance | ✅ built (D-214) | — |
| Backend handoff | ✅ [../handoff/backend-integration.md](../handoff/backend-integration.md) | — |

## Test suite
| Command | What | Count | Result |
|---|---|---|---|
| `npm test` | unit + component tests (`node:test`, happy-dom + Testing Library) | 114 | ✅ |
| `npm run e2e` | Playwright core flows, keyboard only (rental checkout, return, add product + conflicts) | 7 | ✅ |
| `npm run audit` | Playwright audits: axe (37), states incl. permission and conflict (104), motion (68), responsive (83), screen reader (10) | 302 | ✅ |
| `npm run perf` | dropped-frame profile, opt-in (`PERF=1`) | 2 | ✅ |
| `npm run typecheck`, `npm run lint`, `npm run build` | | | ✅ |
| `check:contrast`, `check:availability`, `check:checkout`, `check:bookings` | Phase 2–7 checks | | ✅ |

Unit tests added in Phase 10:
- **Dates** `src/lib/day.test.ts`: month/year/leap boundaries, daylight saving (whole UTC days), inclusive ranges, "a 5-day rental with a 2-day buffer blocks 7 days", `toStoreDay` across time zones and at store midnight.
- **Overlap** `src/lib/availability.test.ts`: the overlap rule at touching days, effective windows of overdue items, `freeByDay`, `checkCart` (buffer on both sides, cancelled/completed never block, holds within one cart, last unit, sales vs future bookings, `excludeBookingId`, mode and status mismatches), `findDoubleBookings`.
- **Money** (existing, Phase 9) `src/lib/money.test.ts`, `invoice.test.ts`, `reports.test.ts`.
- **DateRangePicker** `src/components/ui/DateRangePicker.test.tsx`: picking a range, booked and cleaning days refused with the reason, the buffer on a start day, latest possible return, min/max, roving tabindex with arrows/Home/End/PageDown, legend words.
- **Scanner capture** `src/hooks/useScanCapture.test.tsx`: the burst rule (speed, length, Enter timing, pauses, timestamps not handler time), the page-wide hook (stops Enter, ignores typing, dialogs, chords, disabled, latest callback), and `ScanField` (scan keeps search text, Enter searches, keys with nothing focused land in the field).

## Running it
```
npm test
npm run e2e          # builds and starts on :3100 unless E2E_BASE is set
npm run audit
npm run perf         # optional; CPU=6 for a slower device
node scripts/lighthouse.mjs http://localhost:3100
node scripts/bundle-sizes.mjs http://localhost:3100
```
Reports: `e2e/.report` (HTML), `e2e/.reports/*.json` (per-check data, screenshots in `shots/`). Both are git-ignored.
