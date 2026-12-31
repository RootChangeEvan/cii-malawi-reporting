-- Explore the Evidence: recheck the insights when new journals arrive.
-- Once a day the database asks the Edge Function cii-explore to compare the group
-- figures with the ones it last checked against. If a new month counts, every open
-- insight is tested and the result is stored beside it. The insight's own words
-- and status only change when a person decides.
-- Apply this before deploying the function: the function reads the new column.

-- The latest result for each insight:
-- {verdict: holds|weaker|fails|cant_tell, why, months, suggested: {title, found, evidence}|null,
--  figures, checked_on, decided: date|null}
alter table public.insights add column if not exists recheck jsonb;

-- One row per recheck. seen = the figures it was checked against, by cohort and month.
create table public.explore_rechecks (
  id             bigserial primary key,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  first_look     boolean not null default false,   -- the starting point: nothing was tested
  new_months     text[] not null default '{}',
  seen           jsonb not null default '{}',
  results        jsonb not null default '[]',
  error          text,
  model          text,
  input_tokens   int,
  output_tokens  int
);
-- only one at a time
create unique index explore_rechecks_one_running on public.explore_rechecks ((true)) where finished_at is null;

alter table public.explore_rechecks enable row level security;
revoke all on public.explore_rechecks from anon, authenticated;
grant all on public.explore_rechecks to service_role;
grant usage, select on sequence public.explore_rechecks_id_seq to service_role;

-- The daily check has its own private link, made here and never shown anywhere else.
insert into public.explore_access (name) values ('Automatic recheck');
