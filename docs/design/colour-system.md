# The Bridal Vault: Colour System (locked)

**Concept:** crisp white, true black, and one confident accent, wild cherry `#C4143F`. Black and white do the structural work (text, surfaces, strong buttons, sidebar), and cherry is reserved for brand moments and the main action. All values live in `src/styles/tokens.css` and are exposed as semantic Tailwind names in `tailwind.config.ts`. Never use raw hex in components.

Every pairing below was calculated with the WCAG 2.1 contrast formula.

## Core palette

| Role | Token | Hex | Used for | Contrast |
|---|---|---|---|---|
| Page and cards | `--bg`, `--surface` | `#FFFFFF` | Backgrounds | |
| Muted surface | `--surface-muted` | `#F6F6F6` | Table headers, zebra rows, hover | |
| Sunken surface | `--surface-sunken` | `#EDEDED` | Wells, pressed ghost buttons | |
| Text | `--text` | `#0A0A0A` | Body and headings | 19.8:1 on white |
| Secondary text | `--text-secondary` | `#404040` | Supporting copy | 10.4:1 |
| Subtle text | `--text-subtle` | `#5C5C5C` | Captions, metadata | 6.7:1 |
| Placeholder | `--text-placeholder` | `#767676` | Input placeholders | 4.5:1 |
| Control edge | `--border-strong` | `#8A8A8A` | Input, select, checkbox edges | 3.4:1 on white |
| Divider | `--border` | `#E5E5E5` | Decorative lines only | |
| **Wild cherry** | `--cherry` | `#C4143F` | Primary buttons, links, key accents | White text 6.0:1 |
| Cherry hover | `--cherry-hover` | `#A50F34` | Primary hover | White text 7.7:1 |
| Cherry active | `--cherry-active` | `#8A0C2B` | Primary pressed | White text 9.7:1 |
| Cherry tint | `--cherry-subtle` | `#FDECF1` | Selected rows, soft buttons | |
| Cherry text | `--cherry-text` | `#A50F34` | Small cherry text on tints | 6.8:1 on tint |
| Cherry on dark | `--cherry-on-dark` | `#FF6B8E` | Cherry text or icons on black | 7.3:1 on ink |
| **Black** | `--ink` | `#0A0A0A` | Dark buttons, sidebar, kiosk attract | White text 19.8:1 |
| Black hover | `--ink-hover` | `#262626` | Dark button hover | 15.1:1 |
| Raised black | `--ink-raised` | `#171717` | Admin sidebar, toasts | White text 17.9:1 |

## Semantic and status colours

| Meaning | Solid | Text on tint | Tint |
|---|---|---|---|
| Success | `#146C3A` (white 6.5:1) | `#14532D` (8.0:1) | `#E6F4EA` |
| Warning | `#8A5300` (white 6.3:1) | `#6B4300` (7.6:1) | `#FDF0CF` |
| Error | `#9B1C1C` (white 8.2:1) | `#7F1D1D` (8.6:1) | `#FBE9E7` |
| Info | `#1D5C99` (white 6.9:1) | `#17497A` (7.9:1) | `#E4EEF9` |

| Booking status | Text | Background | Icon |
|---|---|---|---|
| Draft | `#404040` | `#F6F6F6` | pencil, dashed border |
| Reserved | `#17497A` | `#E4EEF9` | calendar-check |
| Picked up | `#6B4300` | `#FDF0CF` | arrow-up-right |
| In cleaning (returned) | `#4A2D7A` | `#EEE7F8` | sparkles |
| Completed | `#14532D` | `#E6F4EA` | check |
| Cancelled | `#404040` | `#EDEDED` | x, strikethrough label |

| Calendar block | Text | Background | Pattern |
|---|---|---|---|
| Free | `#14532D` | `#DDF1E4` | plain |
| Booked | `#8A0C2B` | `#FAD3DE` | solid |
| Cleaning | `#6B4300` | `#FBE8B8` | diagonal hatch with `#F2D68A` stripes |
| Selected range | `#FFFFFF` | `#0A0A0A` | solid black |

Chart series, in order: cherry `#C4143F`, near-black `#262626`, blue `#1D5C99`, amber `#A8681A`, green `#146C3A`, purple `#6B3FA0`, grey `#737373`. Each is 4.5:1 or better on white. Always add direct labels or patterns.

## Button system

| Variant | Look | Use for |
|---|---|---|
| `primary` | Cherry fill, white text | The one main action in a region: Checkout, Save, Sign in, Reserve |
| `dark` | Black fill, white text | Strong secondary actions, and **destructive confirmations** (with a trash icon) |
| `outline` | White, black border, black wipes in on hover | Secondary actions: Hold cart, Cancel, Back |
| `ghost` | Transparent, grey wash on hover | Toolbar and tertiary actions |
| `subtle` | Cherry tint, cherry text | Soft emphasis: Add note, Apply discount |

Sizes: `sm` 36px (dense tables), `md` 44px (default), `lg` 48px (POS), `xl` 56px (kiosk).

## Usage rules

1. **One primary button per region.** Never two cherry buttons side by side.
2. **Cherry is the brand, not the error colour.** Because cherry is red, errors must never rely on red alone. Error messages use the darker brick tones above, always with an alert icon and text. Destructive confirmations use the **black** `dark` button with a trash icon and specific wording ("Delete product"), never cherry.
3. **Cherry glow appears only on hover** of primary buttons. At rest, nothing glows.
4. **Colour is never the only signal.** Status pills carry icons and labels, cleaning days are hatched, errors carry icons and text, chart series are labelled.
5. **Focus is a black 2px outline with a 2px gap** that works on every background. On dark surfaces, add the `on-dark` class and it flips to white.
6. **Disabled controls** use `--surface-disabled` and `--text-disabled`, a not-allowed cursor, and a `disabledReason` tooltip.
7. **Areas:**
   - Admin: white page, black sidebar (`ink-raised`) with a cherry active indicator (`cherry-on-dark`), compact density.
   - POS: white page, large `lg` buttons, cherry only on Checkout.
   - Kiosk: black attract screen with white serif type and cherry accents, white browsing screens, `xl` buttons.
   - Auth: white card, large black or cherry brand panel on desktop.
8. **Dark mode** is out of scope. Tokens are semantic, so it can be added later.
