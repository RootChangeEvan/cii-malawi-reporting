# Malawi CII reporting system: stage 1 (form and database)

Files:
- `index.html`: the monthly family journal form (English and draft Chichewa). It's one small page, about 18 KB when compressed.
- `sw.js`, `manifest.webmanifest`, `icon.svg`: these let the form open with no signal and be added to a phone's home screen.
- `db/001_schema.sql`, then `db/002_dashboard_rows.sql`, then `db/003_review_fixes.sql`: the database for a new Supabase project, kept separate from STAR.
- `db/008_past_journals.sql`: room for the past family journals (June 2023 to April 2025). Applied and loaded on 31 Dec 2026; the journals themselves are never kept in this repository. The public pages leave them out.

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

### Family journeys (`journeys.html`)
- One dot per family in each group. Tap one to follow its income, savings and debt month by month next to the group average, with key moments and what the family wrote.
- It shows single families, so it opens only with a private link: the same `explore_access` links as Explore the Evidence, kept on the device. `journeys.html#k=<token>` works too. Turning a link off closes both pages.
- The journals come from the database function `family_journeys` (`db/010_family_journeys.sql`), which checks the link and returns CII family codes but no names, phone numbers or villages. They must never be saved in this repository. `journeys.js` works out the changes and key moments, with the same income rule as the dots on the Income page.
- New journals extend the page by themselves. The latest three months are the last ones in which 75% of that round's families reported.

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
The CII team asks questions in plain words, and Claude answers from the group figures, the family journals and the insight log. Findings worth keeping are logged as New until a person keeps, edits or drops them. The log is given to Claude with every question, so later answers build on earlier ones.

- **Who can use it:** only people with a private link, `explore.html#k=<token>`, since 31 Dec 2026. The `CII team` row in `explore_access` is one shared link for the team. To give someone their own, add a row with their name. To turn a link off, set its `active` to false; to replace it, give it a new token. These links are separate from the journal links and never open a family's journal. Do not open the page to everyone again while it reads family journals.
- **What Claude sees:** the files in `data/`, `dashboard_rows`, the insight log, and figures counted from the family journals for sets of 5 or more families. The function reads journals without codes, names or written answers (`db/009_explore_families.sql`), and `families.js` turns them into those figures before Claude is asked anything.
- **Figures:** `supabase/functions/cii-explore/figures.js` does the sums, with the same rules as `cii-core.js`. Change them together, then run `node --test supabase/functions/cii-explore/*.test.mjs`.
- **What is saved:** every question and answer, with the figures behind it (`explore_questions`), and the insights (`insights`). None of it can be read with the publishable key, and none of it belongs in this public repository.

### Setup
1. Apply `db/005_explore.sql` and `db/009_explore_families.sql`. Load the first insights from the private seed file kept in the project folder.
2. Deploy `supabase/functions/cii-explore` with JWT verification off (the function checks the private link itself). In cii-malawi the deployed function is one line that imports `index.ts` from this repository at a fixed commit, so a merge alone does not change it: deploy again with the new commit.
3. In Supabase, under Edge Functions > Secrets, add `ANTHROPIC_API_KEY` (in cii-malawi it is saved as `CII_Explore`, which also works). Never put the key in this repository or in a page. Optional: `EXPLORE_MODEL` (default `claude-opus-5-6`) and `EXPLORE_DAILY_LIMIT` (questions a day for the whole team, default 100).
4. Add a row to `explore_access` for the team, or one for each person, and send them their link.
