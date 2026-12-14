# UI revamp (December 2026)

Branch: `feature/ui-revamp`. The app is being rebuilt to match the Figma designs
([ChhapaKhata design file](https://www.figma.com/design/cSxzXH7Nd37t3NDx0BPOaM)), screen by
screen. This note lists what has changed so far and what is still to come.

OM Traders does not track production, so the designs have no production board, job stages
or progress bars. Shops that switch production tracking on (Settings → Shop) still see
their production cards and the Production page; nothing was removed for them.

## Status

| Area | State |
|---|---|
| Look and feel (colours, font, cards) | Done |
| Sidebar and top bar | Done |
| Dashboard | Done |
| Orders, Customers, Money, Stock, Staff, Insights, Reports, Settings | Next, one section at a time, following the Figma screens |

## Look and feel

| Before | Now |
|---|---|
| Cool slate greys (`#F8FAFC` page, `#0F172A` text) | Warm stone greys: page `#FAFAF9`, borders `#E7E5E4`, text `#1C1917`, muted text `#78716C` (4.8:1, passes WCAG AA) |
| Inter | **Geist** (self-hosted, `@fontsource-variable/geist`); Noto Sans Devanagari stays as the fallback for Nepali |
| Flat cards, 12 px corners | White cards with a soft shadow, 16 px corners, controls 10 px |
| Uppercase table headers | Quiet sentence-case headers |
| Dark navy logo tile | Orange logo tile (app logo, `favicon.svg`, `brand/logo-mark.svg`) |

Orange stays the one accent: the main button on a screen, the active sidebar item, the
focus ring, card links.

The neutral colour scale keeps its old name (`slate`) in the theme, so every existing
`c="slate.6"` in the code picks up the new warm greys without edits; `stone` is the same
scale under its real name.

### Chart colours

Defined in `frontend/src/lib/chartColors.ts`. The four category colours (orange
`#EA580C`, teal `#0D9488`, indigo `#6366F1`, gold `#CA8A04`, then grey for "Other") were
checked with a palette validator for colour-blind separation, lightness and contrast.
Because gold is light on white and teal/orange are close for one kind of colour
blindness, every chart names its parts in a legend with values, and segments are split
by a thin white gap. Age of dues uses one orange ramp, light (new) to dark (old).

## Sidebar and top bar

- **Sidebar** is white, with sentence-case section names. The open page shows on an
  orange wash.
- **Counts** beside menu items: open orders (confirmed, in production, ready) beside
  *Orders*, items under their stock level beside *Inventory*. They come from a new small
  endpoint, `GET /api/v1/nav-counts/`, which sends each count only to people allowed to
  open that page. Bills have no count, because an invoice's balance is worked out from
  the ledger and is too costly to count on every page.
- **Settings** is pinned to the bottom of the sidebar, with the fiscal year under it.
  Rows are a little tighter so the whole menu fits a 768 px-high laptop screen.
- **Top bar:** the shop's name and address on the left, then the search box, the bell and
  the account menu.
  - **Search** (`Ctrl K`, or `⌘ K` on a Mac) finds orders, customers and bills by number,
    name or phone in one box. Each kind is searched only if the user may open it.
  - **The bell** lists things that need attention: an old backup, and items below their
    stock level. A dot shows when there is something.
  - **New order** left the top bar on computers. It is now a button on the Dashboard
    and Orders pages. On phones the small orange **+** stays in the top bar.

## Dashboard (owner)

Laid out as in Figma, top to bottom:

1. **Four figures for this BS month:**
   - **Sales this month:** compared with the same days of last month (e.g. "+12% on
     Kartik"), with a small line of how it went.
   - **Collected this month:** as a share of the month's bills, with small bars.
   - **Dues to collect:** how many customers owe, with a bar and a list by age (0–30,
     31–60, 61–90, over 90 days). The over-90 amount shows in red.
   - **Calendar** of the BS month: today in orange, Saturdays in red, and a dot under any
     day someone was absent. The arrows move between months.
2. **Sales and collections:** billed (solid line with a light fill) against collected
   (dashed line), with this week's figures on top. It can show *12 weeks*, *6 months* or
   *This year* (the fiscal year from Shrawan). Next to it, **Staff today**: who is
   present or absent, with a *Mark attendance* button.
3. **Dues to follow up:** oldest unpaid first, with "Due since 9 Shrawan, 4 months" and a
   call button. Next to it, **Low stock** with a bar for how far each item is under its
   level, and **Recent payments** with how much came in over the last 2 days.
4. **Three donuts:**
   - *Money in this month* by payment mode;
   - *Orders this month* by status;
   - *Stock value* by kind of stock, at each item's latest purchase rate. Items never
     bought through Purchases are counted separately and said so.

**Changes from before:**
- The 30-day sales bar chart and the full attendance register were taken off the
  dashboard. The register is still on Staff → Attendance.
- The header now reads "Monday, 28 Mangsir 2083", with *Receive payment* and *New order*
  beside it.

**Front desk and operators** see what they saw before (today's sales and collections,
their own printing, low stock, dues to follow up, recent payments) in the new card style.

### Server changes for the dashboard

| Endpoint | What was added |
|---|---|
| `GET /api/v1/dashboard/` (owner) | `month`: payments by mode (with counts), orders by status, dues by age, sales and collections this month with last month's same days, a figure per day, and stock value by kind. `payments_last_2_days` for anyone who can see payments |
| `GET /api/v1/dashboard/trend/?period=weeks\|months\|year` (owner) | Billed and collected per week (Sunday to Saturday) or per BS month |
| `GET /api/v1/nav-counts/` | Open orders, low-stock items, and whether backups need attention, each only for those allowed |

The month and trend figures are in `backend/apps/reports/dashboard.py`, with tests in
`backend/apps/reports/tests/test_insights.py`.

## Not changed

- No data, permission or billing rule changed. Only what the screens show changed, plus
  the three read-only additions above.
- Printed bills and statements keep their own layout.
- The PNG app icons (Home Screen icons) still show the old dark tile; they will be
  redrawn from the new orange mark.

## Waiting after the revamp

From OM Traders (14 Dec 2026):
- **Merge customers:** some customers were entered more than once under the same name.
  The owner wants to merge them himself, so this needs a screen for him to use.
- **Delete customers:** remove some customers altogether. Customers with bills or
  payments cannot simply disappear, because invoices must stay. They would be hidden
  instead.
