# Malawi CII reporting system: stage 1 (form and database)

Files:
- `index.html`: the monthly family journal form (English and draft Chichewa). It's one small page, about 18 KB when compressed.
- `sw.js`, `manifest.webmanifest`, `icon.svg`: these let the form open with no signal and be added to a phone's home screen.
- `db/001_schema.sql`, then `db/002_dashboard_rows.sql`, then `db/003_review_fixes.sql`: the database for a new Supabase project, kept separate from STAR.

## How people use it
- **Families** get their own link on WhatsApp: `https://<site>/index.html?t=<family access_token>`. It opens only that family's journal.
- **Volunteer coordinators** get one link each: `https://<site>/index.html?t=<coordinator access_token>`. It lists every family in their assigned groups with a status for the month: Not started, Started, Waiting for signal or Sent. They tap a family to fill in that family's journal. Several families can be in progress on one phone at once.
- Answers are saved on the phone as they're typed. A journal sent with no signal waits in an outbox and goes out by itself when the signal comes back. If a send is retried, the journal is still stored only once. If the database refuses a journal, it is marked "Needs fixing" and the others still go out. A sent journal can be reopened with its answers and corrected; the earlier version is kept in `journals_replaced`.
- Each journal starts with last month's household members, goals and businesses already filled in.
- No email address is collected.

## Setup
Done on 21 Dec 2026: the Supabase project `cii-malawi` (ref `uocukefbdkutcgksanwz`, Frankfurt) has been created, `db/001_schema.sql` (then `db/002_dashboard_rows.sql`) has been applied with the 12 groups, and the access rules were tested on it. `index.html` already holds the project URL and publishable key.

Still to do:
1. (Done, see above.)
2. Load the families (code, group, joined date, contact details) into `families`. Each family gets an `access_token` automatically.
3. Add coordinators to `staff` (role `facilitator`) and assign their groups in `group_contacts`.
4. Host the four files, for example on GitHub Pages.
5. Send each family and coordinator their link on WhatsApp. To turn a link off, give that person a new `access_token`.

## Privacy
- Names, villages and phone numbers are kept only in `families`, which only admins can read.
- Household members are stored without names.
- The publishable key can only call functions that check a family or coordinator token.
- Dashboard figures are hidden for any group-month with fewer than 5 journals.

## Before launch
- A native Chichewa speaker on the CII team needs to check every Chichewa line in the `T` block of `index.html`.
- Someone in Malawi should test the keyboard microphone in Chichewa on a real phone.

## Tested
- On a local Postgres: the access rules (wrong family or wrong coordinator is refused), retried sends, replacing a journal and the summary view.
- In a phone-sized Chrome window: a full journal filled in with no signal, the page reloaded while offline, then sent once the signal came back. All answers landed in the database.

## Dashboard pages
- `dashboard.html` holds four pages, one per tab: Savings, Income, Debt and Family life (`#savings`, `#income`, `#debt`, `#life`). It replaced the separate Overview and Analysis pages; `overview.html` now only sends people there, and old links such as `dashboard.html?ind=debt_burden` open the right tab.
- Every page has the same order: one finding, one main chart, supporting charts, group by group, then "Every number" (any measure by month, for each round or group, a table and a CSV download), closed until someone presses "See all the numbers". An `?ind=` link opens it.
- `pages.js` and `pages.css` are the code and extra styles for these pages.
- `cii-core.js` and `cii.css` are shared by these pages and Explore the Evidence. When either changes, raise the `?v=` number where the pages load it, so nobody gets a new page with an old stylesheet.
- Look: dark green `#06402b` and yellow `#ffc93c`, rounded cards, Figtree (kept in `fonts/`, open licence, so no outside font service is used). The form uses the phone's own font to stay light. Its styles are inside `index.html`.

### Timeline (`timeline.html`)
- Plays savings, income and debt month by month, with averages by joining year, a line for each group, and a box of events and price changes. `timeline.js` and `timeline.css` hold the code.
- Every line (average, group, family) turns dashed after a cohort's last investment (June 2024 for families who joined in 2023, June 2025 for 2024). `ENDED` in `timeline.js` lists the cohorts this applies to; the month comes from `data/payments.json`.
- Choosing one year of families fits the months, slider, events and scale to them, from the month they joined.
- It can also draw a line for each family, but only if `data/families.json` is present. That file holds family-level figures. This repository and its site are public, so the file is in `.gitignore` and must never be added.

### Prices and events (update these by hand)
- `data/prices.json`: Malawi's national consumer price index (NSO, Dec 2021 = 100) and the official kwacha per US dollar rate, by month. Add a month when the NSO publishes it. Each month says whether it is official, worked out from year-on-year inflation, or estimated. Money is shown in the prices of the latest data month that has an index.
- `data/payments.json`: what each family is paid, by cohort and month (US dollars): the monthly journal payment and the $125 investments. From the "2025-2028 Payments" sheet; group-level only.
- `data/events.json`: a dated list of cohort starts, investments, the devaluation and data gaps, read by Explore the Evidence.

### Where the figures come from
- Lines, group comparisons and "Every number" are worked out from `data/history-2023-2025.json` (group reports, Jun 2023 to Aug 2025) plus live journals through the Supabase function `dashboard_rows`. Published report figures are never replaced by journals. A new month counts once at least 75% of the families in every group being compared have reported (`MIN_REPORTED` in `cii-core.js`). If a group stops for good, take it into account there, because the cohort waits for it.
- `data/family-findings.json` holds the family-by-family counts: families earning more or less, size of debt, where they save, goals and so on. They were counted once from the journals to April 2025 and are cohort totals. The headlines use them, plus `pooled_reports`, averages taken from the group reports to Aug 2025. The headlines are fixed text, so check they still hold when new data arrives. To keep them up to date from new journals, `dashboard_rows` needs a matching summary added. One exception: `income_change_percent` lists each family's change in income as a percentage, sorted by size, for the dots on the Income page. Never add a code, name, group or kwacha amount to it. Raise the `?v=` where `pages.js` loads this file when it changes.
- Charts are always adjusted for inflation. The money switch (adjusted, actual, US dollars) is in "Every number".
- Definitions match the old reports. Average savings is across all reporting families. Average debt is across families that have debt. When groups are combined, each group is weighted by its number of families. Income by source is the average across families that have that kind of income.
- Privacy: only group-level figures leave the database. A group-month with fewer than 5 journals shows no averages, and debt and income-by-source averages need at least 5 families.
- Add `?test=1` to the address to include the test group.

## Explore the Evidence (`explore.html`)
The CII team asks questions in plain words, and Claude answers from the group figures and the insight log. Findings worth keeping are logged as New until a person keeps, edits or drops them. The log is given to Claude with every question, so later answers build on earlier ones.

- **Who can use it:** for now, anyone who opens `explore.html`. They can ask questions and read and change the insight log. To close it before sharing the site outside the team, run `update explore_access set active = false where name = 'CII team';`. Only private links then work: `explore.html#k=<token>`, one per person, from the `explore_access` table. These links are separate from the journal links and never open a family's journal. To turn one off, set its `active` to false.
- **What Claude sees:** the files in `data/`, `dashboard_rows` (group-level only) and the insight log. Never families, names, phone numbers or single journals.
- **Figures:** `supabase/functions/cii-explore/figures.js` does the sums, with the same rules as `cii-core.js`. Change them together, then run `node --test supabase/functions/cii-explore/figures.test.mjs`.
- **What is saved:** every question and answer, with the figures behind it (`explore_questions`), and the insights (`insights`). None of it can be read with the publishable key, and none of it belongs in this public repository.

### Rechecking insights when new journals arrive
- Once a day the database asks the function whether the group figures have changed since the last check. If nothing has, it stops there and Claude is not used.
- It rechecks when a new month counts for a cohort (75% of families in every group), or when a month already checked moves by a tenth or more in income, savings or debt burden. New months added to `data/history-2023-2025.json` count too.
- Claude tests each open insight and records: still holds, weaker, no longer holds, or can't be tested. A verdict must rest on figures that reach the new months. Insights built on single families' journals usually can't be tested, because the function only sees group figures.
- Nothing changes by itself. Doubts show at the top of the insight log, with suggested wording, and a person uses it, keeps the insight, edits it or drops it. Until then, answers mention the doubt.
- Results are kept in `explore_rechecks`. After three failed tries in a week it pauses. To stop it: `select cron.unschedule('cii-recheck');`.
- `recheck.js` decides what is new; run `node --test supabase/functions/cii-explore/recheck.test.mjs`.
- To switch it on, in this order: apply `db/006_recheck.sql`, deploy the function, apply `db/007_recheck_schedule.sql`.

### Setup
1. Apply `db/005_explore.sql`. Load the first insights from the private seed file kept in the project folder.
2. Deploy `supabase/functions/cii-explore` with JWT verification off (the function checks the private link itself).
3. In Supabase, under Edge Functions > Secrets, add `ANTHROPIC_API_KEY` (in cii-malawi it is saved as `CII_Explore`, which also works). Never put the key in this repository or in a page. Optional: `EXPLORE_MODEL` (default `claude-opus-5-6`) and `EXPLORE_DAILY_LIMIT` (questions a day for the whole team, default 100).
4. To open the page to everyone, add a row to `explore_access` named `CII team`, with the `OPEN` value in `explore.html` as its token. For private links, add a row for each person and send them their link.
