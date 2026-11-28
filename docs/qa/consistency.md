# Consistency pass (Phase 10)

Copy tone, button labels, date and money formats, icons, spacing and focus order, checked across `src/app` and `src/components` (2026-11-14). Mostly grep audits backed by the Playwright suite.

**Result: green.** Five inconsistencies fixed; nothing left open.

| Area | Rule (where it comes from) | How checked | Result |
|---|---|---|---|
| Money | Integer minor units, shown only through `formatMoney` / `<Money>` / `StoreMoney` / `money()` with the store's currency, digits and locale (CLAUDE.md) | grep for `toFixed`, `toLocaleString`, hard-coded `₹`, `/ 100` on amounts | ✅ none on money. `/ 100` appears only for basis points → percent (`1250 bp` → `12.5%`), the same way in all five places. Unit tests: `money.test.ts` |
| Dates | Whole UTC days via `src/lib/day.ts`; instants via `formatInstant` / `instant()` in the **store** timezone; "today" from `toStoreDay` (CLAUDE.md, E18) | grep for `toLocaleDateString`, `toLocaleString`, `new Intl.DateTimeFormat`, `toISOString().slice(0, 10)` | ✅ **fixed 1**: held-cart times used the browser's locale and timezone (`HeldCartsDrawer`); now `instant()`. The two remaining `Intl.DateTimeFormat` calls format whole days with `timeZone: 'UTC'` (DayPicker summary, the settings format preview). Unit tests: `day.test.ts` |
| Copy: apostrophes and quotes | Curly ’ “ ” everywhere in the UI | grep for straight `'` inside UI strings | ✅ **fixed 2**: "Couldn't load this list" (DataTable), "Changes can't be saved…" (admin offline banner) |
| Copy: ellipsis | `…` (one character) | grep for `...` in strings | ✅ none |
| Copy: tone | Plain, second person, what happened + what to do; no blame, no codes; errors from `errorMessage()` | read every new string; the error pages, offline lines and dialog reasons follow the existing phrasing ("You’re offline. This needs a connection.") | ✅ new strings match; the offline reason is one shared constant (`OFFLINE_REASON`) |
| Button labels | Retry is always **Try again**; dismiss is **Cancel** in forms and **Close** on read-only panels; verbs first ("Add product", "Confirm return") | grep for label variants | ✅ every retry says "Try again" (30), none "Retry"; navigation is a link (`ButtonLink`, D-110): **fixed 3**: the 403 screen's "Go to the POS" was a button that pushed a route |
| Duplicate controls | One clear (×) per search field | responsive screenshots | ✅ **fixed 4**: the browser's search cancel button is hidden globally |
| Icons | lucide-react only, `aria-hidden` when decorative, 16/20 px in UI | grep for other icon libraries and inline SVG | ✅ only lucide; inline SVG only where an icon is drawn or animated: the button and checkbox ticks, the confirmation and kiosk check-marks, the QR code, the idle countdown ring |
| Colours | Semantic tokens only, no raw hex in components (CLAUDE.md) | grep `#[0-9a-f]{3,6}` in `src/app`, `src/components` | ✅ none in components (hex only in `tokens.css`, `icon.svg` and the email theme, where email HTML needs literal colours) |
| Spacing | Tailwind scale and tokens (`gap-section`, `h-control`, `min-h-target`), no arbitrary px | grep for `p-[13px]`-style values | ✅ none |
| Headings | One `h1` per screen, card titles `h2`, no skipped levels | axe `page-has-heading-one`, `heading-order` | ✅ **fixed 5**: register `h1`, 404 `h1`, card titles `h3` → `h2` |
| Focus order | DOM order = visual order; no positive `tabIndex`; focus lands somewhere sensible after every action | grep `tabIndex={1+}`; keyboard-only flows; login Tab-order test | ✅ none positive; flows pass with Tab only; dialogs return focus (POS: to the scan field); a dialog fading out no longer swallows keys (D-220) |
| Status | Never colour alone: icon + word on pills, patterns on the calendar | DateRangePicker legend test; axe | ✅ |

Notes for later (not inconsistencies, just worth knowing):
- Basis-point percentages are formatted inline (`${bp / 100}%`) in five places; a `formatPercentBp()` helper in `src/lib/money.ts` would make a locale-aware percent (e.g. `12,5 %`) a one-line change if the store ever needs it.
- `DayPicker` builds its summary with its own `Intl.DateTimeFormat`; it matches `formatDayLabel` output exactly but could call it.
