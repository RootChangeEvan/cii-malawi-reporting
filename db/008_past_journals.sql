-- The past family journals (June 2023 to April 2025), moved in from the
-- "Survey data" tab of the reports sheet. No names, phone numbers, villages,
-- emails or IP addresses are stored. The journals themselves are personal
-- records, so they are loaded straight into the database and never kept here.
--
-- (006 and 007 are the insight recheck, in its own pull request.)
--
-- To undo the whole move:
--   delete from journals where source = 'survey_2023_2025';
--   delete from families f where family_code ~ '^\d{3}$'
--     and not exists (select 1 from journals j where j.family_id = f.id);
--   drop table survey_originals, survey_questions;

-- ------------------------------------------------------- where each came from
alter table public.journals
  add column if not exists source text not null default 'form'
    check (source in ('form', 'survey_2023_2025')),
  add column if not exists check_notes text[] not null default '{}',
  add column if not exists suggested_family_id uuid references public.families(id);
comment on column public.journals.check_notes is
  'Known problems with a past journal: wrong_family_code (typed under another family; see suggested_family_id), entered_twice, copy_of_october_2023, household_details_wrong, sex_realigned (May 2024: sex was one row out in the sheet and is put back; relation could not be). Empty = no known problem.';
comment on column public.journals.suggested_family_id is
  'The family this journal probably belongs to. Not yet confirmed by the team.';
create index if not exists journals_suggested_family_idx on public.journals (suggested_family_id);

-- Before May 2024 the journals gave one income per person, not one per source.
alter table public.journal_members
  add column if not exists income_total numeric(14,2) check (income_total >= 0);
comment on column public.journal_members.income_total is 'Income for the month as typed in the past journals. Blank for journals sent with the form.';

-- Still one journal per family and month, except past ones typed under the
-- wrong family or typed twice, which wait here until the team confirms them.
alter table public.journals drop constraint if exists journals_family_id_period_month_key;
create unique index if not exists journals_family_month_key on public.journals (family_id, period_month)
  where not (check_notes && array['wrong_family_code', 'entered_twice']);

-- ------------------------------------------------------- answers as typed
create table if not exists public.survey_originals (
  sheet_row     int primary key,          -- row in the "Survey data" tab
  response_id   text,
  submitted_at  text,                     -- as typed; the sheet mixes date formats
  family_code   text,
  group_name    text,
  month         date,
  journal_id    uuid references public.journals(id) on delete set null,
  answers       jsonb not null,           -- {sheet column: answer}
  note          text
);
create index if not exists survey_originals_journal_idx on public.survey_originals (journal_id);
create table if not exists public.survey_questions (
  col       text primary key,             -- sheet column, the key in answers
  question  text not null
);
do $$
declare t text;
begin
  foreach t in array array['survey_originals', 'survey_questions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated
                    using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- ------------------------------------------------------- the public pages
-- dashboard_rows feeds the public pages, which already show these months from
-- the published reports. It keeps to journals sent with the form, so nothing
-- on the pages changes. Same function as 004 with one line added.
create or replace function public.dashboard_rows(p_include_test boolean default false)
returns table (
  cohort smallint, group_name text, month date, source text, families int, roster int,
  people int, avg_household_size numeric, female int, male int,
  families_saving int, avg_savings numeric, families_with_debt int, avg_debt numeric,
  avg_income numeric, median_income numeric, income_satisfaction numeric,
  inc_informal_emp numeric, inc_informal_bus numeric, inc_formal_emp numeric, inc_formal_bus numeric,
  ppl_informal_emp int, ppl_informal_bus int, ppl_formal_emp int, ppl_formal_bus int,
  housing_owned int, housing_rented int, housing_rent_free int,
  sat_housing numeric, sat_health numeric, sat_school numeric, sat_grades numeric, sat_quality_time numeric,
  families_debt_over_income int)
language sql stable security definer set search_path = public as $$
  with jm as (
    select jr.id, jr.family_id, f.group_id, jr.period_month,
      avg(m.income_informal_emp) filter (where m.income_informal_emp > 0) ie, avg(m.income_informal_bus) filter (where m.income_informal_bus > 0) ib,
      avg(m.income_formal_emp) filter (where m.income_formal_emp > 0) fe, avg(m.income_formal_bus) filter (where m.income_formal_bus > 0) fb,
      count(*) filter (where m.income_informal_emp > 0) pie, count(*) filter (where m.income_informal_bus > 0) pib,
      count(*) filter (where m.income_formal_emp > 0) pfe, count(*) filter (where m.income_formal_bus > 0) pfb
    from journals jr join families f on f.id = jr.family_id
    left join journal_members m on m.journal_id = jr.id
    where jr.source = 'form'
    group by jr.id, jr.family_id, f.group_id, jr.period_month
  ), live as (
    select jr.period_month, jm.group_id, count(*)::int n,
      sum(jr.household_size)::int people, round(avg(jr.household_size),2) ahs,
      sum(jr.female_count)::int fem, sum(jr.male_count)::int mal,
      count(*) filter (where jr.saves)::int fs, round(avg(coalesce(jr.savings_amount,0))) asv,
      count(*) filter (where jr.has_debt)::int fd, case when count(*) filter (where jr.has_debt) >= 5 then round(avg(jr.debt_amount) filter (where jr.has_debt)) end ad,
      round(avg(jr.monthly_income)) ai,
      round((percentile_cont(0.5) within group (order by jr.monthly_income))::numeric) mi,
      round(avg(jr.income_satisfaction),2) ais,
      case when count(jm.ie) >= 5 then round(avg(jm.ie)) end ie, case when count(jm.ib) >= 5 then round(avg(jm.ib)) end ib, case when count(jm.fe) >= 5 then round(avg(jm.fe)) end fe, case when count(jm.fb) >= 5 then round(avg(jm.fb)) end fb,
      sum(jm.pie)::int pie, sum(jm.pib)::int pib, sum(jm.pfe)::int pfe, sum(jm.pfb)::int pfb,
      count(*) filter (where jr.housing_tenure='owned')::int ho,
      count(*) filter (where jr.housing_tenure='rented')::int hr,
      count(*) filter (where jr.housing_tenure='rent_free')::int hf,
      round(avg(jr.sat_housing),2) s1, round(avg(jr.sat_health),2) s2, round(avg(jr.sat_school),2) s3,
      round(avg(jr.sat_grades),2) s4, round(avg(jr.sat_quality_time),2) s5,
      count(*) filter (where jr.has_debt and jr.debt_amount > coalesce(jr.monthly_income, 0))::int fo
    from journals jr join jm on jm.id = jr.id
    group by jr.period_month, jm.group_id
  )
  select g.cohort, g.name, l.period_month, 'journals'::text, l.n,
    (select count(*)::int from families f where f.group_id = g.id
       and f.joined_on <= (l.period_month + interval '1 month - 1 day')
       and (f.left_on is null or f.left_on >= l.period_month)),
    case when l.n >= 5 then l.people end, case when l.n >= 5 then l.ahs end,
    case when l.n >= 5 then l.fem end, case when l.n >= 5 then l.mal end,
    case when l.n >= 5 then l.fs end, case when l.n >= 5 then l.asv end,
    case when l.n >= 5 then l.fd end, case when l.n >= 5 then l.ad end,
    case when l.n >= 5 then l.ai end, case when l.n >= 5 then l.mi end,
    case when l.n >= 5 then l.ais end,
    case when l.n >= 5 then l.ie end, case when l.n >= 5 then l.ib end,
    case when l.n >= 5 then l.fe end, case when l.n >= 5 then l.fb end,
    case when l.n >= 5 then l.pie end, case when l.n >= 5 then l.pib end,
    case when l.n >= 5 then l.pfe end, case when l.n >= 5 then l.pfb end,
    case when l.n >= 5 then l.ho end, case when l.n >= 5 then l.hr end, case when l.n >= 5 then l.hf end,
    case when l.n >= 5 then l.s1 end, case when l.n >= 5 then l.s2 end, case when l.n >= 5 then l.s3 end,
    case when l.n >= 5 then l.s4 end, case when l.n >= 5 then l.s5 end,
    case when l.n >= 5 then l.fo end
  from live l join groups g on g.id = l.group_id
  where p_include_test or not g.is_test
  order by 1, 2, 3;
$$;
revoke all on function public.dashboard_rows(boolean) from public;
grant execute on function public.dashboard_rows(boolean) to anon, authenticated;
