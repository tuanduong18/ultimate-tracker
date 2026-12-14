# Finance & Budgeting

Track what you spend, cap it by category, and keep recurring costs from going unnoticed.
This is the first domain built, and it is complete: everything below is built.

The domain is about **understanding spending**, not about balances. Income and savings goals
are deliberately out of scope — see [Out of scope](#out-of-scope).

- **Release:** v0.1 (core), v0.2 (subscriptions, budget alerts); import shipped ahead of any release
- **Scope name:** `finance`
- **API prefix:** `/api/v1/finance`
- **Code:** [`backend/app/api/v1/finance.py`](../../backend/app/api/v1/finance.py) ·
  [`services/finance/`](../../backend/app/services/finance/) ·
  [`models/finance.py`](../../backend/app/models/finance.py)

---

## Status

**Built:**

- Categories — full CRUD, each with a name, a colour and an optional symbol picked from a shared
  list (see [Category symbols](#category-symbols)).
- Expenses — full CRUD, each with its own currency, amount, optional category, date and note.
- Transactions tab — every expense, searchable and filterable, exportable to Excel, and
  importable from a spreadsheet. See [Transactions](#transactions) and [Import](#import).
- Budgets — full CRUD. A budget is a named cap applied to **any number of categories**
  (many-to-many) or to **all spending**, of one of two kinds: **monthly**, which starts fresh every calendar month, or
  **custom**, over one fixed date range. See [Budgets](#budgets).
- Multi-currency — every expense and budget stores its own currency. Totals convert into the
  user's display currency server-side, using rates stored in the `exchange_rates` table by a
  daily scheduled job; requests never call open.er-api.com. The same table decides which
  currencies can be picked. See [Exchange rates](#exchange-rates).
- Budget progress — spend-to-date against each cap, converted.
- Budget alerts — a notification when a budget reaches its early warning (80% by default, or
  off) and when it reaches its cap, from an hourly scheduled job. See
  [Budget alerts](#budget-alerts).
- Breakdowns — spend by category and spend by period (bars of as many days as the person picks),
  both filterable by category and comparable across two date ranges. The charts open on a saved
  list of categories, kept on the account. See
  [The charts' starting categories](#the-charts-starting-categories) and [Days per bar](#days-per-bar).
- Finance pages — tabs under the Finance title: **Overview** (summary tiles, the two comparison
  charts, the latest expenses and budget progress), **Transactions**, **Budgets**,
  **Subscriptions**, **Categories**. Expenses are added from the Add expense dialog beside the
  title, or the header's Log menu.
- Subscriptions — tracking with free trials, automatic renewal into expenses, reminders and
  renewal notices. Shipped ahead of its v0.2 slot. See [Subscriptions](#subscriptions).
- Arranging — budgets and categories can be put in any order, kept on the account. See
  [Arranging lists](#arranging-lists).
- **On the Android app** — everything above, as native screens with the same rules and words:
  an **Overview** (the two tiles, latest expenses, both charts under one shared range and
  category filter, and rows into each part), **Transactions** (search and the three filters, and
  **Export** and **Import**), **Budgets**, **Subscriptions** (with renew early) and **Categories**
  (symbols, a sixteen-colour palette in place of the web's free picker — a colour picked on the
  web is kept — and drag to arrange). Adding and editing open as full-screen forms; deletes and
  early renewals confirm in Android's own dialog. Export builds the same file from the rows on
  screen and hands it to Android's share sheet (save to Files or Drive, open in Sheets, send);
  Import is the web's flow — template, choose the file from Android's picker, check, import — as
  a full-screen form. Code: `mobile/src/app/(tabs)/finance/` and `mobile/src/app/(forms)/`.

### Out of scope

Decided on 2026-10-24, not deferred:

- **Income tracking**, and with it a net position. Your bank already shows what came in and
  what is left; this app is for understanding where the money goes, which the bank does not
  show. The domain stays expense-only — there is no income/expense type split.
- **Savings goals**, for the same reason: a balance-and-target question, which a bank answers
  better.

Revisit either only if the Insights domain finds a concrete use for it.

---

## Transactions

The Transactions tab (`/finance/expenses`) is the full list: every expense, newest first.

**Everything is filtered in the browser.** The tab fetches all of the user's expenses once,
walking `GET /finance/expenses` 500 rows at a time until a short page, then searches and
filters locally. One person's expenses stay in the thousands (a few a day is a thousand or two
a year), so filtering on the keystroke needs no request, and the backend stays plain CRUD.
Rows are drawn 50 at a time behind **Show N more**, with "Showing 50 of 312".

**A row leads with what the expense was**: its description, or — when it has none — its
category, with the line under it shortened to the date. A badge in front carries the category's
colour and symbol (or initial), as on every row, so a column of expenses can be skimmed by category.
There is no "No description" placeholder.

- **Search** works like Ctrl+F: one case-insensitive phrase, found anywhere in what a row shows
  — description, category name (including "Uncategorised", also matched as "Uncategorized"),
  the date as displayed and as `YYYY-MM-DD`, and the formatted amount. Each field is matched on
  its own, so a phrase never spans two.
- **Filters:** date (Any time, This month, Last month, Last 30 days, This year, or open-ended
  From / To), categories (with the uncategorised bucket switched separately), and amount. An
  amount range is always **in one currency** and compares amounts as recorded, never
  converted: "over 50" means different things in SGD and VND, and converting first would make
  which rows match drift with the exchange rate.
- **Summary line:** "12 of 312 transactions · S$120.00 + ₫50,000" — one exact total per
  currency, summed as decimal strings. Not converted: the browser has no rate table.
- **The URL holds the filters** (`?q=&from=&to=&category=&currency=&min=&max=`), so a filtered
  view survives a reload and can be bookmarked.

**Export to Excel** covers every matching row, not only the ones drawn. The tab posts the
filtered ids and the filters in words to `POST /finance/expenses/export`, which answers with an
`.xlsx` built by openpyxl:

- a **Transactions** sheet — Date, Description, Category, Amount, Currency and *Amount (display
  currency)* — with real date and number cells formatted to each currency's decimals, a frozen
  header and an autofilter. A row whose rate is missing leaves its converted cell blank rather
  than writing 0;
- an **About this export** sheet: when, how many rows, and the filters.

Sending ids rather than filters keeps the filter logic in one place, so the file cannot
disagree with the screen. Ids that are not the caller's, or no longer exist, are left out.
Every text cell is typed as a string, so a description beginning with `=` never becomes a
formula.

### Endpoints

| Method | Path | Notes |
|---|---|---|
| `GET` | `/finance/expenses` | Newest first. `?limit=` (1–500, default 100), `?offset=`, `?start_date=`, `?end_date=`. Ordered by `spent_on`, `created_at`, `id`, so paging never repeats or skips a row. |
| `POST` | `/finance/expenses` | Create. |
| `PATCH` | `/finance/expenses/{id}` | Partial update; explicit `null` clears `category_id` or `description`. |
| `DELETE` | `/finance/expenses/{id}` | `204`. |
| `POST` | `/finance/expenses/export` | Body `{"expense_ids": [...], "filters": ["Search: taxi", ...]}` (up to 50,000 ids, 20 filter lines). Answers `.xlsx` as an attachment, `transactions-YYYY-MM-DD.xlsx`. |

---

## Import

Expenses come in from a spreadsheet in three steps, all in one dialog behind **Import** on the
Transactions tab ([`services/finance/imports.py`](../../backend/app/services/finance/imports.py)):

1. **Download the template.** An `.xlsx` made for the user: an **Expenses** sheet with exactly the
   columns the importer reads, a **How to fill this in** sheet, and a hidden **Lists** sheet that
   feeds the drop-downs.
2. **Upload the filled-in file.** The server reads it and answers with a preview. Nothing is
   saved.
3. **Confirm.** The same file is sent again and imported in one transaction.

**Fixed columns, not a column-mapping step.** The template is the layout: `Date`, `Description`,
`Category`, `Amount`, `Currency` — the five the export leads with, in the same order, so **an
exported file imports as it is** (its extra converted-amount column is ignored). A bank statement
gets pasted into the template. Column names are matched however they are capitalised; other
columns are ignored; the first row with anything in it holds the names, and `Date` and `Amount`
are required.

**The template is personal.** The Category column's drop-down lists the user's own categories
(a warning, not a block, on a name that isn't one); the Currency column's lists the supported
currencies; Date and Amount cells check their type. It holds no example row — one left in by
mistake would be imported — the instructions sheet shows one instead.

| Column | Required | Read as |
|---|---|---|
| Date | Yes | A date cell, or text `2026-10-24` or `24/10/2026` — **day first**, never guessed: `05/10` read the wrong way round is a wrong expense nobody notices |
| Description | No | Up to 500 characters |
| Category | No | Matched to the user's categories however it is capitalised. A name they don't have is **created on import**, in the next unused colour of a fixed palette. Blank or "Uncategorised" is no category |
| Amount | Yes | A number cell, or text like `12.50`, `1,250.00`, `250000`. A comma is a thousands separator only where it groups three digits — `12,50` is refused, not read as 1,250. More than 0, within the currency's decimals |
| Currency | No | A supported code; blank is the profile's **preferred** currency |

**Files:** `.xlsx` (the first worksheet; formulas give their saved values) or CSV in UTF-8, with
or without Excel's BOM, delimited by `,`, `;` or tab — whichever the first line uses most. An
old `.xls` is refused with a message to save it as `.xlsx` or CSV. Caps: 5 MB and 5,000 rows,
refused outright rather than cut short, and an `.xlsx` that would unpack past 100 MB is refused
unread.

**Rows with problems are left out, not blocking.** The preview lists every problem by its
spreadsheet row number and column, in words ("“31/02/2026” isn’t a date…"); the rest can be
imported straight away, and the fixed file uploaded later.

**Duplicates** are rows with the same date, amount, currency and description (case and spaces
ignored) as an expense already recorded. Category is not compared: the file's may be newer.
They are matched **one for one** — two identical coffees in the file and one already saved
leaves one of the two as new — which is also what makes re-uploading a partly imported file
safe. Left out unless the user ticks them in.

The upload is the request body itself (`application/octet-stream`), read with a size cap as it
streams in; one file needs no multipart form.

### Endpoints

| Method | Path | Notes |
|---|---|---|
| `GET` | `/finance/expenses/import/template` | `.xlsx` attachment, `expenses-template.xlsx`. |
| `POST` | `/finance/expenses/import/preview` | Body: the file. Answers `{rows, problems}`: each row with `row` (spreadsheet number), the values as read, `new_category` and `duplicate`; each problem with `row`, `column` and `message`. Saves nothing. |
| `POST` | `/finance/expenses/import` | Body: the same file. `?include_duplicates=true` keeps duplicates. `201` with `{imported, duplicates_skipped, problem_rows_skipped, categories_created}`. |

A file that can't be read as a whole is `422 IMPORT_FILE_REJECTED` with a message written for
the person; over 5 MB is `413 IMPORT_FILE_TOO_LARGE`.

---

## Budgets

A budget caps spending in one or more categories, or all spending, in its own currency. There
are two kinds, and the kind decides which days count:

| Kind | Dates stored | Measured over, when viewing a month |
|---|---|---|
| **Monthly** | `starts_on` = the 1st of its first month; `ends_on` = the last day of its last month, or null for ongoing | That calendar month only — a fresh cap every month |
| **Custom** | the exact range the user picked; `ends_on` required | The whole range, in every month it touches |

**Monthly budgets reset by calculation, not by writing anything.** Progress for a month counts
only that month's expenses, so nothing happens when a month turns over and no scheduled job is
involved. Looking at an earlier month — the Budgets panel's ‹ month › control, or
`GET /finance/budgets/progress?month=YYYY-MM-DD` — simply measures that month instead. Without
`month`, the endpoint uses the current month in the profile's timezone.

**A custom budget is one cap.** A trip from 25 September to 8 October shows in both months'
views and reports the same full-range spend in each, because splitting it by month would invent
two caps the user never set.

**All spending is a flag, not every category ticked.** `budgets.all_spending` covers every
expense: each category, categories created after the budget, and expenses with no category. A
budget of chosen categories counts only its `budget_categories` rows, so ticking every box is a
snapshot that misses next month's new category, and it never counts uncategorised spend. An
all-spending budget has no `budget_categories` rows and needs no category to exist.

- Create: `all_spending: true` with no `category_ids` (or an empty list); otherwise at least one
  category id. Both at once is a 422.
- Update: `all_spending: true` drops the categories; `all_spending: false` must come with
  `category_ids`. Sending `category_ids` to an all-spending budget without
  `all_spending: false` is a 422 `INVALID_BUDGET_SCOPE`, because the flag would contradict them.
- The form offers **Chosen categories** (the default, so a hurried "Groceries" is refused rather
  than capping everything) or **All spending** (the default when no category exists yet). With
  every box ticked under chosen categories, it says to choose All spending to count new ones.

Rows written before `period` existed are all `custom`, which is exactly what they already meant.
There is deliberately **no rollover** of unspent money into the next month, and no weekly or
yearly kind yet; `period` is a CHECKed string so either can be added without an enum migration.

There is no single "budget left" figure on the dashboard. Budgets cover different dates,
categories and currencies, so any total across them would be wrong; each is shown against its
own cap instead.

---

## Budget alerts

**Status: built. Release: v0.2.**
[`services/finance/budget_alerts.py`](../../backend/app/services/finance/budget_alerts.py), run
by the hourly `budgets` job ([Background jobs](./platform.md#background-jobs)) — never by a
request, so logging an expense does not itself send anything.

Each run measures every budget whose window holds the user's today exactly as the Budgets tab
does (`budget_progress`: the budget's own currency, its covered categories or all spending)
and sends:

| Kind | When | Example |
|---|---|---|
| `budget_warning` | spend reaches `warn_at_percent` of the cap | "Food is 85% spent" — "SGD 340.00 of SGD 400.00 spent in October 2026, SGD 60.00 left." |
| `budget_exceeded` | spend reaches the cap | "Food is over budget" — "…SGD 12.50 over."; at exactly the cap, "Food is fully spent" |

- **The warning is per budget**: `warn_at_percent` on `budgets`, 1–99, **80 by default**, or
  null for none; the form offers 50, 75, 80 and 90%. Reaching the cap is always announced. A
  budget that jumps straight past its cap gets only the exceeded alert.
- **Once per window and cap.** The dedupe key is
  `budget:<id>:<window start>:<threshold>:<cap><currency>`: a monthly budget warns afresh every
  month, and raising a cap lets it warn again; a re-run sends nothing new.
- **An alert stays in the inbox while it still applies.** Each run moves to the history every
  inbox alert it would not send now — the warning once the exceeded alert supersedes it, and any
  alert whose budget was raised, deleted or spent less after an edit, or whose window ended. The
  same rule as currency notices. Spend that dips under a threshold and climbs back within the
  same window and cap is not announced twice.
- **Past windows are never alerted**: a backdated expense that pushes last month over is
  history, not news. A custom budget alerts only while its range holds today.
- **A missing exchange rate** skips that user for the run (logged as
  `budget_alerts.rate_unavailable`) and leaves their alerts as they were.
- Alerts are notices: fixed once sent, "Got it" moves one to the history, "View budgets" links to
  the tab. On each budget's bar, a notch marks where its warning fires.
- **Budget alerts can be turned off**
  ([notification preferences](./platform.md#notification-preferences)). Then nothing new is
  sent, while alerts already in the inbox still move to the history when they stop applying.
  Turned back on, the next run announces whatever still applies.

---

## Subscriptions

**Status: built. Release: v0.2, shipped early.** Schema, CRUD service and routes, the renewal
job, reminders and renewal notices, scheduled by pg_cron in production.

Recurring costs are the spending that hurts most and gets watched least: they are invisible
between renewals, and each one individually looks too small to bother cancelling. Tracking them
as ordinary expenses does not work, because an expense is a thing that already happened — a
subscription is a commitment that will keep happening until you stop it.

### What it must do

1. **Track a subscription** — name, amount, currency, category, how often it renews, and an
   optional free trial.
2. **Renew automatically.** On each billing date the subscription writes a row into `expenses`
   for its amount and moves on to the next billing date. No button: the card is charged whether
   or not anyone opens the app, so the record follows the charge rather than waiting for a click.
3. **Remind three days before each charge**, and before a free trial turns into one, and keep
   the reminder open until the charge happens or the user acts on it. Enough warning to cancel.
   The lead time is a setting (`SUBSCRIPTION_REMINDER_LEAD_DAYS`); the reminder is sent once,
   not once per day.
4. **Renew early by hand.** A plan paid before it runs out — prepaid, or renewed manually — is
   logged on the day it was paid, not on the billing date. One button, confirmed, and the
   automatic renewal then leaves that charge alone. See [Renewing early](#renewing-early).

Without the expense, a renewal is a date change that never reaches your spending totals, and
budgets silently under-report. The renewal is what makes a subscription real money. The
reminder is what keeps automatic renewal honest: a forgotten subscription surfaces before each
charge, not after.

### Data model

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid FK to `profiles.id` | cascade |
| `category_id` | uuid FK to `categories.id`, nullable | renewals inherit it |
| `name` | varchar(80) | "Spotify" |
| `amount` | numeric(20, 3) | what one renewal costs |
| `currency` | varchar(3) | |
| `interval_unit` | varchar(5) | `day` / `week` / `month` / `year`, CHECKed |
| `interval_count` | smallint, default 1 | every *N* units: quarterly is `month` × 3 |
| `started_on` | date | the day the user signed up |
| `trial_ends_on` | date, nullable | first paid charge when there is a free trial |
| `next_billing_on` | date | the next charge; maintained by the server |
| `cancelled_on` | date, nullable | set to cancel, may be in the future; null to resume |
| `note` | text, nullable | |
| `created_at` | timestamptz | |

The amount lives on the subscription, not on each renewal, because the user defines it once and
every renewal reuses it. When a price changes, the user edits the subscription and future
renewals pick up the new amount — past expense rows are historical fact and are never rewritten.

Renewal expenses are ordinary rows in `expenses` with no link back to the subscription, so the
expense table stays independent of this feature. They are told apart by category, which is why
every profile is seeded with a "Subscriptions" category. The server never picks it by name: an
omitted `category_id` means uncategorized, and the subscription form preselects the user's
category named "Subscriptions" (case-insensitive) when one exists, and otherwise the first in
their order, as a new expense does. Renaming or deleting that
category therefore breaks nothing — the form falls back to the first category.

Cancelling sets `cancelled_on` rather than deleting the row. A hard delete exists for mistakes;
expenses already written survive it.

### Billing dates

The first paid charge — the **anchor** — is `trial_ends_on` when there is a trial, otherwise
`started_on`. Every later charge is computed from the anchor, never from the previous charge:

```
charge k = anchor + k × (interval_count interval_units)
```

Month and year intervals clamp to the end of the month rather than overflowing: a subscription
anchored on 31 January bills on 28 February (29 in a leap year), not 3 March, and then on
31 March. Counting from the anchor is what keeps clamping from walking the date backwards a few
days every month. Day and week intervals need no clamping.

`next_billing_on` is stored rather than computed on read so the daily job is an indexed range
scan. It is recalculated whenever the schedule actually changes — interval, start, trial end,
or cancellation; the edit form sends every field, so a value sent unchanged does not count — and
otherwise only the renewal job and [renewing early](#renewing-early) move it.

A recalculation takes the first charge on or after today, then moves past as many charges as
were already recorded from today on under the old schedule: today's, if the job has taken it,
and any renewed early. Counting them, rather than keeping the old date, lets a corrected billing
day take effect at once while an edit made after a renewal never charges for the same period
twice.

A subscription created with a start date in the past does **not** back-fill the charges before
today: the user has most likely recorded those already, and guessing would double-count.
Resuming a cancelled subscription likewise skips the charges it missed while cancelled.

"Today" is the user's today, in the timezone on their profile.

### Endpoints

| Method | Path | Notes |
|---|---|---|
| `GET` | `/finance/subscriptions` | List: live first, soonest charge first; cancelled last. |
| `POST` | `/finance/subscriptions` | Create. Omitted or `null` `category_id` means uncategorized. |
| `PATCH` | `/finance/subscriptions/{id}` | Edit — including amount, which affects future renewals only. |
| `POST` | `/finance/subscriptions/{id}/renew` | Renew early: log the next charge as today's expense and move on to the one after. `409 SUBSCRIPTION_CANCELLED` when a cancellation stops that charge. |
| `DELETE` | `/finance/subscriptions/{id}` | Hard delete. Expenses already written survive. |

### Renewal job

**Built** ([`services/finance/renewals.py`](../../backend/app/services/finance/renewals.py)). The
`subscriptions` job finds every subscription whose `next_billing_on` has come in the user's
timezone and that is not cancelled as of that charge, and for each one, in a **single
transaction**:

1. writes an expense for the amount, in the subscription's currency and category, dated to the
   billing date it covers (not the day the job ran), with the subscription's name as its note;
2. replaces the charge's reminder with a renewal notice, "Netflix auto-renewed on 23 Oct — It
   cost USD 15.49" ("Your … trial ended on …" for a trial's first charge), in the inbox, or
   straight in the history when the user had snoozed the reminder — or with
   no notice at all when the user has turned Renewals off, though the expense is still written;
3. advances `next_billing_on` to the following charge.

If the job missed days, it repeats this until `next_billing_on` is in the future, so each
missed charge is recorded against the period it belongs to and budgets for that period stay
accurate. Only the latest catch-up notice goes to the inbox; the rest go to the history.

Doing everything in one transaction is what makes the job safe to re-run: once a charge is
recorded, `next_billing_on` has already moved past it. The row is locked while processed
(`FOR UPDATE SKIP LOCKED`), so two overlapping runs cannot both take the same charge.

### Renewing early

**Built** (`renew_subscription` in
[`services/finance/subscriptions.py`](../../backend/app/services/finance/subscriptions.py)).
Some plans are paid before they run out — a prepaid plan topped up early, a domain renewed a
week ahead. The money leaves on that day, so that is where the expense belongs. The card's
**Renew** button (a calendar-check icon) asks first — "Renew now? Logs USD 15.49 today for the
22 Nov 2026 charge." — and then, in one transaction:

1. writes an expense for the amount, in the subscription's currency and category, dated
   **today** in the user's timezone, with the subscription's name as its note;
2. advances `next_billing_on` past the charge it paid for, so the job will not record that
   charge again when its day comes;
3. removes that charge's reminder, and adds the next one's if it is already within three days.

**The billing day stays.** Renewing early extends the plan from when it would have run out, not
from today: a charge due 22 Oct, renewed on 19 Oct, is logged on 19 Oct, and the next charge is
22 Nov. No renewal notice is sent — the user is the one who renewed.

The row is locked (`FOR UPDATE`) as the job locks it, so a renewal by hand and the job cannot
both take the same charge. Pressing it again renews a further period ahead, as prepaying two
months would. A charge a cancellation stops cannot be renewed (`409`); the button is not shown
then. Deleting the expense does not move the date back, which is why the button confirms first.

### Reminders

**Built** ([`services/finance/reminders.py`](../../backend/app/services/finance/reminders.py)).
One reminder per subscription per charge date, kept live from two sides through the same
`sync_reminder`:

- **The scheduled job** creates it **three days** before the charge, in the user's timezone, and
  rewrites its countdown each day — "Netflix renews in 3 days", "in 2 days", "tomorrow"; "Your …
  trial ends in …" when the charge is the end of a free trial. Each day's rewrite comes back
  unread, so the bell asks again, unless the reminder is snoozed.
- **An edit** to the subscription's name, amount, currency or schedule rewrites it at once, in
  the same transaction, and unsnoozes it. Moving the charge out of the three-day window removes
  it; cancelling on or before the charge, or deleting the subscription, deletes it. A new
  subscription due within three days gets its reminder as it is created.

**Snoozing** means "I'm renewing anyway": the reminder leaves the bell, keeps counting down
quietly in the history, and its renewal notice goes straight to the history too. **Unsnooze**
brings it back, for a mispress; so does editing the subscription.

The reminder is **deleted on its charge day** by the renewal job, or as soon as the charge is
[renewed early](#renewing-early). A reminder left behind — a charge a cancellation stopped — is
cleaned up by the next run. No reminder is sent on the
charge day itself: a run that missed the window does not send a late one.

Delivery is in-app; on the Android app the same rows will also reach the phone's notification tray ([platform.md](./platform.md#phone-notifications)). There is no email channel, by choice.
[Budget alerts](#budget-alerts) use the same mechanism; the two are not built twice.

**Subscription reminders can be turned off**
([notification preferences](./platform.md#notification-preferences)). Turning them off deletes
the live reminders in the same request, and `sync_reminder` — the one path for both the job and
subscription edits — writes none while they are off. Turned back on, they return at the next
`subscriptions` run. Renewal notices have a switch of their own, Renewals.

---

## Category symbols

**Status: built on both clients.** The category form (new and edit) has a **Symbol** grid — the
30 symbols and *None* — beside a preview of the badge, and expense and category rows draw the
symbol in the category's badge. **Subscription rows do too**: a badge always stands for its
category, so the same colour and symbol mean the same thing on every list. (They showed the
service's initial — "N" for Netflix — until 2026-11-22; beside rows with symbols, a letter read as
"a category without one". The name beside the badge tells subscriptions apart.) The two
halves of the dictionary are `frontend/lib/category-symbols.ts` (lucide) and
`mobile/src/lib/finance/category-symbols.ts` (Material Symbols); a test on each pins the 30 keys.
An edit on the phone sends the symbol only when it changed, so a key it doesn't know is kept.

A category can carry a symbol beside its colour: `categories.icon`, nullable `String(32)`.

- **It stores our own key** — `food`, `home` — never an icon library's name. The web draws
  lucide icons and the phone Material Symbols; each app maps the key to its own set in code, so
  either can change icon sets without touching this data.
- **The API checks only the key's shape**, `^[a-z][a-z0-9-]{0,31}$`, not membership of the list:
  adding a symbol needs no backend deploy. Add it to both apps in the same change; an app that
  meets a key it doesn't know shows the category's initial, as it does for no symbol (null).
- **`PATCH` with `"icon": null` clears it**; leaving the field out keeps it.
- **The starter categories come with symbols**: Food → `food`, Rent → `home`, Education →
  `education`, Entertainment → `entertainment`, Subscriptions → `subscriptions`, Other →
  `other`. Categories created by an import start without one.
- **Why not a table of icons**: the web has to map keys to icon components in code anyway (only
  the imported ones reach the bundle), a table would be a second copy of that map, and the phone
  would show whatever a row said before its own release was tested. Considered and dropped,
  2026-11-06.

The list — key, web (lucide), phone (Material Symbol) — all 30 checked against the installed
packages:

| Key | Web | Phone | Key | Web | Phone |
|---|---|---|---|---|---|
| `food` | `Utensils` | `restaurant` | `fitness` | `Dumbbell` | `fitness_center` |
| `groceries` | `ShoppingCart` | `shopping_cart` | `education` | `GraduationCap` | `school` |
| `coffee` | `Coffee` | `local_cafe` | `books` | `BookOpen` | `menu_book` |
| `home` | `House` | `home` | `entertainment` | `Clapperboard` | `movie` |
| `bills` | `Receipt` | `receipt_long` | `games` | `Gamepad2` | `sports_esports` |
| `utilities` | `Zap` | `bolt` | `music` | `Music` | `music_note` |
| `phone` | `Smartphone` | `smartphone` | `subscriptions` | `Repeat` | `autorenew` |
| `internet` | `Wifi` | `wifi` | `shopping` | `ShoppingBag` | `shopping_bag` |
| `transport` | `Bus` | `directions_bus` | `clothes` | `Shirt` | `checkroom` |
| `car` | `Car` | `directions_car` | `gifts` | `Gift` | `redeem` |
| `fuel` | `Fuel` | `local_gas_station` | `pets` | `PawPrint` | `pets` |
| `travel` | `Plane` | `flight` | `kids` | `Baby` | `child_care` |
| `health` | `HeartPulse` | `health_and_safety` | `beauty` | `Sparkles` | `spa` |
| `insurance` | `Shield` | `shield` | `savings` | `PiggyBank` | `savings` |
| `work` | `Briefcase` | `work` | `other` | `Tag` | `sell` |

---

## Arranging lists

**Status: built.** Budgets and categories each have an **Arrange** button in their panel
header (Budgets on both the Overview and its own tab). It switches the list to compact rows
with a drag handle and Move up / Move down buttons; **Save order** sends the new order and
**Cancel** drops it.

The order is stored on the rows, in a nullable `position` column on `categories` and
`budgets`, so it is the account's and follows the user to every device — not the browser's.

**Subscriptions are not arrangeable**, by choice: they stay in next-charge order, which is the
order worth reading them in.

- **Null until arranged.** Lists sort `position` ascending, nulls first, then by their old
  order: categories by name, budgets latest start first. A list nobody has arranged reads
  exactly as before, and something added after an arrangement appears at the top, where the
  form that made it was, until the list is arranged again.
- **Arranging part of a list.** The Budgets panel shows one month, so it sends only that
  month's budgets. The named rows trade the places they already hold, in the order sent, and
  every other row keeps its place; then the whole list is numbered from 0
  (`_common._rearrange`). Arranging October cannot shuffle September's budgets.
- **The order is the list's everywhere.** Category pickers and filters list categories as the
  API does, so they follow the arrangement. In a picker **Uncategorised comes last**, and a new
  expense starts on the **first category** in the user's order (Uncategorised only when they
  have none) — the top of their own order is the likeliest choice, and the default shows in the
  form before anything is saved. Budget colours do not: they are handed out by
  creation date, so moving a card never recolours it.

### Endpoints

| Method | Path | Notes |
|---|---|---|
| `PUT` | `/finance/categories/order` | Body `{"ids": [...]}`, first to last. `204`. |
| `PUT` | `/finance/budgets/order` | Same; usually one month's budgets — those left out keep their places. |

An id that is not the user's (or no longer exists) is `404 NOT_FOUND`; an id named twice is a
`422 VALIDATION_ERROR`. At most 1,000 ids.

---

## The charts' starting categories

**Status: built on both clients** (2026-11-22). One big, steady cost — rent — flattens
every other slice of the ring and every bar, and the charts used to need it unticked by hand on
each visit, on each device. Now the list the charts open on is saved on the account.

- **Ticking is a look; saving is a decision.** A chart's category filter (one per chart on the
  web, one shared by both charts on the phone) still changes only what is on screen, until the
  page or screen is left. **Save as default** stores what the ticks leave out as the list every
  chart on both clients opens without; **Reset** returns to it; **Select all** and **Clear**
  are unchanged. Saving every tick as it happened was considered and dropped: one quick look at
  Food alone would have become every chart's start, on the phone too, and the web's two filters
  would have had to share one memory or fight over it.
- **What the filter says**: "Charts start without Rent." (or "…with every category."), under
  the list, announced when a save changes it. Save as default shows only when the ticks differ
  from the saved list; Reset only when a list is saved and the ticks are not it. The chip still
  counts what is hidden ("Categories · 1 hidden").
- **What is stored**: `profiles.chart_hidden_categories`, the ids of the categories hidden —
  storing what is hidden means a category made later starts in the charts. **Uncategorised is
  not saved**: it always starts ticked. A list that hides every category can't be saved, since it
  would open every chart on nothing.
- **Only the charts start from it.** The summary tiles, budgets and their alerts, Transactions,
  and exports still count every category: they answer "what did I spend", which rent is part of.
- **The charts wait for it.** Both clients hold the chart requests until the profile and the
  categories have loaded, so a chart asks once, for the right categories, rather than drawing
  rent and then redrawing without it.

### API

No new endpoint: `chart_hidden_categories` (a list of category ids) is on `GET /auth/me`, and
`PATCH /auth/me` replaces it (an empty list shows every category; `null` or leaving it out keeps
it). Ids are stored once each, sorted, at most 1,000. **An id that is not one of the user's
categories is dropped, not refused** — unlike a category in an expense or budget (`422`): the
likeliest one is a category deleted on the other device since this one loaded, which should not
fail the save, and only the user's own ids are ever stored. An id whose category is deleted later
can linger (an array holds no foreign key); the clients ignore ids they don't have, and the next
save drops it.

---

## Days per bar

**Status: built on both clients** (2026-12-13). The spending-over-time chart used to
pick its bar width itself: a bar a day for a month or less, a calendar week (Monday to Sunday)
beyond. Daily bars of a lumpy month are mostly slivers around a few spikes, and the right width
depends on the spending as much as on the range, so the width is now the person's.

- **A stepper beside the chart: "Each bar − 3 days +".** Any number of days from one to the
  whole range. On the web it sits in the chart's own row of controls, beside its category filter;
  on the phone, under the bars, since the range and filter above are shared by both charts and
  only this one has bars.
- **Where it starts**: a day for a range of a month or less, seven days beyond — the old rule, so
  nothing looks different until the stepper is touched.
- **Bars count from the range's first day.** The last bar keeps whatever days are left and can be
  shorter; every bar's label names the days it covers ("29 – 31 Aug"), so a short one reads as
  short for a reason. Seven-day bars are no longer calendar weeks: they start on the range's first
  day, not on a Monday.
- **The pick lasts while the page or screen is open**, like the range, and is not saved. A new
  range keeps it, shortened to the range's length if it no longer fits, and back once a range is
  long enough again.
- **The amounts are exact.** Each bar adds its days' totals as money strings, never as floats, so
  the tooltip on the web and what TalkBack reads on the phone are the cents the API sent.

### API

No change. Both clients now always ask `GET /finance/summary/by-period` for
`granularity=day` and add the days into bars themselves, so changing the width never reloads.
A year of days is 366 small rows. The API's `week` granularity stays, but neither client asks for
it any more.

---

## Exchange rates

Rates live in `exchange_rates`, one row per currency (about 160 rows):

| Column | Type | Notes |
|---|---|---|
| `currency` | varchar(3), PK | |
| `rate_per_usd` | numeric(18, 6) | units of `currency` per 1 USD |
| `updated_at` | timestamptz | when the provider last quoted this rate |
| `delisted_at` | timestamptz, nullable | set when the provider stopped quoting it |

**The refresh job is the only writer.** Run daily by a scheduler —
`POST /api/v1/tasks/exchange-rates` or `python -m app.tasks exchange-rates`, see
[Background jobs](./platform.md#background-jobs) — it fetches open.er-api.com and, in one
transaction, updates or adds every currency it quotes. A failed run raises and leaves the table
as it was.

**The table is the list of supported currencies.** There is no hardcoded list: a currency is
supported while the provider quotes it. `GET /api/v1/finance/currencies` (the dropdowns) returns
the supported ones, and new expenses, budgets, subscriptions and profile currencies must use one
(`422 UNSUPPORTED_CURRENCY` otherwise).

**A currency the provider drops is delisted, not deleted.** The refresh sets `delisted_at` and
keeps the last rate, so:

- entries already recorded in it keep converting, at that last rate;
- it leaves the dropdowns, and new entries can't use it;
- a row already in it stays editable as long as its currency is left alone;
- if the provider quotes it again, the next refresh clears `delisted_at`.

In the same run, the job sends an in-app notification (`currency_delisted`) to everyone with an
expense, budget or subscription in it, or with it as their display or preferred currency, once
per delisting. A refresh that would delist more than 5 currencies at once is refused as a broken
response (`EXCHANGE_RATES_MAX_DELISTED_PER_REFRESH`). Currency notices are the one Finance
notification that [can't be turned off](./platform.md#notification-categories): a total that
can't be converted needs the person to act.

**Reads never call the API.** They serve the table, cached in memory for an hour, however old
it is — stale real rates beat the hardcoded fallback — and log `exchange_rates.stale` once the
rows are more than 48 hours old, which means the scheduler has stopped. Before the job's first
run the table is empty: reads use the hardcoded fallback rates, and only those 10 currencies can
be picked. Run the job once right after deploying.

Only the latest rates are kept: totals convert at today's rate, so last January's total moves a
little as rates move. That is an accepted trade-off for a personal tracker.

---

## Requirements

### Built

- **[Core]** Expense logging — amount, currency, category, date, note. Full CRUD.
- **[Core]** Custom categories — CRUD, colour-coded.
- **[Core]** Budgets — named cap across one or more categories or all spending, monthly (resets
  each month) or over a custom date range, with a month picker for past months.
- **[Core]** Multi-currency with a per-user display currency and server-side conversion.
- **[Core]** Spending dashboard — category and period breakdowns, per-chart range picker,
  category filtering, two-range comparison.
- **[Core]** Transactions — every expense, Ctrl+F-style search, date / category / amount
  filters, export of the matching rows to Excel.
- **[v0.2, shipped early]** Subscriptions — tracking with free trials, automatic renewal that
  writes an expense, a reminder three days before each charge that stays until acted on, and
  renewing early by hand, logged on the day it was paid.
- **[v0.2]** Budget breach alerts — an early warning at a per-budget threshold (80% by default,
  or off) and an alert at the cap.
- **[Ahead of any release]** Import — a personal `.xlsx` template, `.xlsx` or CSV upload, a
  preview before anything is saved, duplicate detection, new categories created on import.
  Fixed template columns replaced the earlier plan of a column-mapping step.
- **[Ahead of any release]** Arranging budgets and categories into the user's own order,
  stored on the account.
- **[Ahead of any release]** The charts' starting categories — a list saved from either client's
  chart filter, stored on the account, that every chart opens without.
- **[Ahead of any release]** Days per bar — the spending-over-time chart's bar width, any number
  of days from one to the whole range, picked beside the chart.

### Planned

Nothing: Finance is complete for its release plan. The switches that turn off subscription
reminders, renewal notices and budget alerts, and the Android app's notification tray, are
platform work, built: [platform.md](./platform.md#notification-preferences).

### Not planned

- Income tracking and savings goals — see [Out of scope](#out-of-scope).

---

## Notes for implementers

- **The schema does not match older drafts of this documentation.** There is no
  `finance_transactions` table with an income/expense type and a payment method. The tables are
  `categories`, `expenses`, `budgets` and `budget_categories`. The column is `colour`, not `color`.
- **Budgets are many-to-many with categories** via `budget_categories`. Any code assuming one
  category per budget is wrong. **Check `all_spending` before reading the categories**: an
  all-spending budget has none, and covers everything.
- **Never sum amounts without converting.** Expenses carry their own currency; adding raw amounts
  across currencies produces a number that means nothing. Conversion belongs in
  `services/finance/summaries.py`, server-side — the browser does not have a rate table.
- **An ORM `None` is not a NULL on insert.** SQLAlchemy leaves a `None` attribute out of the
  INSERT, so a column default fills it. `budgets.warn_at_percent` uses
  `SmallInteger().evaluates_none()` so "warning off" is stored as NULL rather than becoming 80.
  Any new nullable column with a default needs the same.
- **Two models with no relationship are inserted in no promised order.** The importer flushes new
  categories before adding the expenses that reference them; a test fixture adding a profile and
  its category together has to flush the profile first.
