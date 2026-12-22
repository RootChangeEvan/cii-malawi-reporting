-- CII Malawi: stage 3, debt against income.
-- Adds families_debt_over_income to dashboard_rows: how many reporting families
-- owe more than one month's income. A count only, like the other columns, and
-- only when at least 5 families reported. Changes no stored data.
-- The output columns change, so the function is dropped and made again.
drop function if exists public.dashboard_rows(boolean);
create function public.dashboard_rows(p_include_test boolean default false)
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
