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
| Orders, Customers, Money (invoices, payments, ledger) | Done |
| Stock (inventory, stock item, purchases) | Done |
| Staff (attendance, salary, staff list) | Done |
| Insights, Reports (list and each report) | Done |
| Settings (shop, users, backups) | Done |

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

## Charts on list pages

Most list pages now open with a few figures and one or two charts above the list, as in
Figma. They show only on screens 768 px wide or more; on a phone the list comes first,
as before. All of them are read from the existing list endpoints (up to 2,000 rows), so
no server change was needed.

## Orders

- **Above the list:** orders this month by status (donut) and orders per day for the
  last two weeks (bars; hover shows "Friday, 27 Mangsir").
- **List:** the status tabs come first, then the search box. In shops without
  production tracking a **Payment** column shows *Paid*, *Part paid*, *Unpaid* or *Not
  billed* (quotations and cancelled orders). Delivered orders read "Delivered" in the
  deliver-by column.
- **Order page:** each item's description sits on its own grey line. A new **History**
  card lists, newest first, when the order was taken, confirmed, billed, paid, delivered
  or cancelled. Payments read "receipt, then mode and date", with the amount in green.

## Customers

- **Above the list:** number of customers (and new this month), how much they owe you,
  advances held, dues by age, and new customers per month.
- **List:** tabs *All*, *Owe you*, *No dues*. An advance shows in green with the word
  "Advance". The Excel import/export button sits beside *New customer*.
- **Customer page:** "Customer since …", a **Work for them** chart (orders per BS month)
  and their **Last rates**. Orders are paged ten at a time.

## Money

- **Invoices:** billed this month, received this month, still owed; who was billed the
  most (donut); billed against received for six months. A *Type* column shows *Tax
  invoice* or *Bill*.
- **Invoice page:** laid out like the printed bill: logo, shop name, address and PAN,
  "Tax invoice" in orange, bill-to and order, items, totals, amount in words and a
  signature line. The balance card has a green bar for how much is paid.
- **Payments:** today, this month and cash today; money in per day for two weeks; a
  donut by payment mode. The mode filter is now a row of buttons.
- **Ledger:** a chart of how the balance moved in the period (opening, sales, payments,
  closing) and, for the owner, how much customers owed at the end of each month.

## Stock

- **Inventory:** items and groups, items low or out, stock value at buying price; stock
  value by group (donut); the items closest to running out.
- **Stock item:** a 30-day chart of how much was on hand, with the alert level drawn
  across it.
- **Purchases:** bought this month and over six months, suppliers used; bought by
  supplier (donut) and per month (bars).
- **New purchase:** the items are in their own card, and a summary card on the right
  holds the bill total, notes and *Save purchase* ("Stock goes up as soon as you save").

## Staff

- **Attendance:** the day card and **Who came in today** sit side by side. Each worker
  has a round badge with their initials (tap it for their whole month), and a *Locked*
  tag when the month is paid. Below them: **Team attendance** (share of days present,
  per worker) and **Days absent by month** for six months. The register ends with the
  month so far, e.g. "So far: 3 absent days, 2 Saturdays worked".
- **Salary:** the month with its number of days and Saturdays off; three figures (to
  pay, paid, advances given); a donut of the month's salary (paid, still to pay,
  advances) and net pay per month. The table shows the money taken off for absent days
  and added for Saturdays, advances in red, a **Total** row, and a **Pay** button once
  the month has ended (the ⋯ menu still has every action). A card at the end explains
  how net pay is worked out.

## Insights

- Work done and money collected per day in orange and teal, with the BS day under each
  bar and the full date on hover; it can still show a table.
- **Money in by payment mode** (donut), **Busiest days** (average work done per
  weekday), and **This year and last year** (work done per BS month, fiscal year against
  fiscal year).
- Best-selling items and top customers use orange bars.
- **Dues by age** is a donut, with **Owes the most** beside it.
- The **Production** figures show only for shops that track production.

## Reports

- The list is two columns. Each report has a coloured icon, a small sketch of what it
  shows, "Print, PDF or Excel" and an *Open report* button.
- Daily sales and pending dues take the day as Miti or AD, with arrows for the day
  before and after. The figures at the top use the same cards as the rest of the app.
  The buttons read *Print* and *Download Excel*.

## Settings

- **Shop** is in two columns: shop details, bills and quotations, and print layout on
  the left; tax and pricing, work tracking and document numbers on the right. On/off
  settings show the switch at the right of the row. Work tracking says in words what
  happens when production tracking is on or off.
- **Users:** a card for each role explains what it can open. Owner is orange, Admin
  (Finance) blue.
- **Backups:** the backup card shows a green tick when the last backup worked, an amber
  warning when it did not.

## What Figma shows that needs the server (left out for now)

These are in the designs but need data the app does not send yet, so they were left out
rather than guessed:

- Paid or part-paid status on each invoice in the invoice list.
- What the shop owes each supplier, and whether a purchase is paid.
- A cash book with expenses on the Day book (the ledger list stays as it is).
- "Days left" for each stock item (we show the items closest to running out instead).
- Number of orders and last order date for each customer in the customer list.
- Dues by age for one customer on the customer page.
- Orders by status and sales by item group on Insights for any chosen period.
- A printable salary sheet for the whole month.

## Not changed

- No data, permission or billing rule changed. Only what the screens show changed, plus
  the three read-only additions above. Nothing after the dashboard needed a server
  change.
- Printed bills and statements keep their own layout.
- The PNG app icons (Home Screen icons) still show the old dark tile; they will be
  redrawn from the new orange mark.

## Merge and delete customers (asked by OM Traders, 14 Dec 2026)

Built on the branch `feature/customer-merge`, after the revamp. This needed the
server, unlike the revamp.

- **Customers → Find duplicates** (owner and Admin (Finance)): customers that share a
  name, grouped. Tick the one to keep and merge the rest into it.
- **Customer page → ⋯ → Merge with a duplicate**: pick the other record and which
  one to keep.
- **Customer page → ⋯ → Delete customer**: only for a customer with no orders, bills
  or payments. Otherwise it explains why and offers a merge instead.
- A merge moves orders, bills, payments and ledger entries onto the kept customer
  without changing any amount, number or date, fills in a missing phone, address or
  PAN, removes the other record and writes it to the activity log.
- New endpoints: `POST /customers/{id}/merge/`, `GET /customers/{id}/usage/`,
  `GET /customers/duplicates/`, `DELETE /customers/{id}/`.

## Home and sign-in pages (v2.32)

Both pages were redrawn from the Figma pages "Home (public)" and "Sign in". The revamp
had made `--ck-sidebar` white, which left the old sign-in panel and the home page's
"Made for Nepal" band white-on-white.

- One motif on both: the orange page of a khata, faintly ruled, with the double margin line.
- Home: centred headline over the Orders screen on the khata band; the problems as a
  before / after khata; four steps; a new "On the shop PC, and on your phone" section
  (dashboard and a customer's khata on a phone); Made for Nepal on deep orange; contact
  on the khata band. The app pictures are HTML (`HomePictures.tsx`), with made-up data.
- Sign-in: the khata panel with a job slip on a computer, an orange band on a phone.
  Signing in works as before; the heading is now "Sign in".
