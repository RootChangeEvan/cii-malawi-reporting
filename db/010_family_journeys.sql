-- Family journeys (journeys.html): one family's journals, month by month.
-- Single-family records, so they are given only to someone with a private link
-- (the same explore_access links as Explore the Evidence). Without a working link
-- the answer is null. No family code, name, id or village is returned: "n" is a
-- made-up number within the group. Families are numbered in the order they joined,
-- so new families don't change the numbers people already use.
--
-- Same journals as explore_family_rows (db/009): left out are test groups, journals
-- typed under the wrong family or typed twice, and November 2023 (a copy of October).
-- August 2023 keeps its money figures but not its household details.
--
-- To undo: drop function public.family_journeys(text);
create or replace function public.family_journeys(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  with ok as (
    select 1 from explore_access where length(p_token) >= 32 and token = p_token and active limit 1
  ), j as (
    select jr.*, f.family_code, g.name grp, g.cohort, not ('household_details_wrong' = any(jr.check_notes)) hh
    from journals jr join families f on f.id = jr.family_id join groups g on g.id = f.group_id
    where exists (select 1 from ok) and not g.is_test
      and not (jr.check_notes && array['wrong_family_code', 'entered_twice', 'copy_of_october_2023'])
  ), m as (
    select journal_id, count(*) filter (where coalesce(income_total, coalesce(income_formal_emp,0) + coalesce(income_informal_emp,0) + coalesce(income_formal_bus,0) + coalesce(income_informal_bus,0)) > 0) earn
    from journal_members where journal_id in (select id from j) group by 1
  ), b as (
    select journal_id, jsonb_agg(btrim(description) order by position) what
    from journal_businesses where journal_id in (select id from j) and btrim(coalesce(description, '')) <> '' group by 1
  ), o as (
    select journal_id, string_agg(distinct btrim(goal), '; ') filter (where horizon = 'short') short, string_agg(distinct btrim(goal), '; ') filter (where horizon = 'long') long
    from journal_goals where journal_id in (select id from j) group by 1
  ), fam as (
    select grp, cohort, family_code, date_trunc('year', min(period_month)) joined,
      jsonb_agg(jsonb_strip_nulls(jsonb_build_object('m', to_char(period_month, 'YYYY-MM'), 'inc', monthly_income,
        'sav', case when saves = false then 0 else savings_amount end, 'debt', case when has_debt = false then 0 else debt_amount end,
        'hh', case when hh then household_size end, 'earn', case when hh then coalesce(m.earn, 0) end,
        'biz', has_business, 'what', case when has_business then b.what end,
        'inv', investment_number, 'use', investment_use, 'pay', sg_payout, 'plan', sg_payout_use,
        's_income', income_satisfaction, 's_housing', sat_housing, 's_health', sat_health, 's_school', sat_school, 's_time', sat_quality_time,
        'why', income_satisfaction_why, 'short', o.short, 'long', o.long)) order by period_month) js
    from j left join m on m.journal_id = j.id left join b on b.journal_id = j.id left join o on o.journal_id = j.id
    group by grp, cohort, family_code
  )
  select case when exists (select 1 from ok) then coalesce((
    select jsonb_agg(jsonb_build_object('g', grp, 'c', cohort, 'n', n, 'js', js) order by cohort, grp, n)
    from (select *, row_number() over (partition by grp order by joined, md5(family_code || '-journey-' || grp)) n from fam) x), '[]') end;
$$;
revoke all on function public.family_journeys(text) from public, anon, authenticated;
grant execute on function public.family_journeys(text) to anon, authenticated, service_role;
