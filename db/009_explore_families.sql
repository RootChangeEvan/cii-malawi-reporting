-- Explore the Evidence reads the family journals (db/008). Two functions that
-- only the Edge Function's server key can run. Neither returns a family code,
-- name, id or written answer. The Edge Function turns the rows into figures for
-- sets of 5 or more families before Claude sees anything.

-- One row per usable journal. "fam" is only a running number.
-- Left out: test groups, journals typed under the wrong family or typed twice,
-- and November 2023 (a copy of October). August 2023 keeps its money figures but
-- not its household details, which are wrong in the source.
create or replace function public.explore_family_rows() returns jsonb
language sql stable security definer set search_path = public as $$
  with j as (
    select jr.*, dense_rank() over (order by jr.family_id) fam, g.cohort, g.name group_name,
      not ('household_details_wrong' = any(jr.check_notes)) hh
    from journals jr join families f on f.id = jr.family_id join groups g on g.id = f.group_id
    where not g.is_test and not (jr.check_notes && array['wrong_family_code', 'entered_twice', 'copy_of_october_2023'])
  ), p as (
    select m.*, coalesce(m.income_total, nullif(coalesce(income_formal_emp,0) + coalesce(income_informal_emp,0) + coalesce(income_formal_bus,0) + coalesce(income_informal_bus,0), 0), 0) inc,
      row_number() over (partition by m.journal_id order by (m.relation is distinct from 'main_contact'), m.position) = 1 head
    from journal_members m join j on j.id = m.journal_id
  ), h as (
    select journal_id, count(*) filter (where inc > 0) earners,
      sum(inc) filter (where sex = 'female') inc_women, sum(inc) inc_all,
      count(*) filter (where age < 15 or age >= 65) dependants, count(*) filter (where age between 15 and 64) working_age,
      count(*) filter (where age < 15) children, bool_or(education in ('secondary', 'technical')) secondary,
      sum(income_formal_emp) inc_job, sum(income_informal_emp) inc_casual, sum(coalesce(income_formal_bus,0) + coalesce(income_informal_bus,0)) inc_business,
      max(sex) filter (where head) head_sex, max(relation) filter (where head) head_relation, count(relation) relations,
      bool_or(relation = 'spouse') spouse, count(*) filter (where relation = 'parent' and age between 18 and 80) parents
    from p group by journal_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('fam', fam, 'cohort', cohort, 'group', group_name, 'month', to_char(period_month, 'YYYY-MM'),
    'income', monthly_income, 'savings', coalesce(savings_amount, 0), 'debt', case when has_debt then debt_amount when not has_debt then 0 end,
    'saves_group', save_group, 'saves_home', save_home, 'debt_types', debt_types, 'has_business', has_business,
    'income_satisfaction', income_satisfaction, 'health', sat_health, 'housing', sat_housing, 'school', sat_school, 'family_time', sat_quality_time,
    'earners', earners, 'inc_job', inc_job, 'inc_casual', inc_casual, 'inc_business', inc_business,
    'size', case when hh then household_size end, 'children', case when hh then children end,
    'dependants', case when hh then dependants end, 'working_age', case when hh then working_age end,
    'secondary', case when hh then secondary end,
    'inc_women', case when hh then inc_women end, 'inc_all', case when hh then inc_all end,
    'woman_alone', case when hh and relations > 0 then head_sex = 'female' and not coalesce(spouse, false) and not (head_relation = 'parent' and parents > 1) end
  ) order by fam, period_month), '[]') from j left join h on h.journal_id = j.id;
$$;

-- How many families wrote about something. Counts by group only; the answers
-- themselves never leave the database. With no words, the words used by the
-- most families (5 or more).
create or replace function public.explore_answer_counts(p_field text, p_words text[] default '{}', p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  if p_field not in ('businesses','goals','actions','investment_use','support','payout_use','why_income','why_health','why_housing','why_school','why_family_time') then
    raise exception 'unknown field' using errcode = '22023';
  end if;
  with j as (
    select jr.*, g.cohort, g.name group_name
    from journals jr join families f on f.id = jr.family_id join groups g on g.id = f.group_id
    where not g.is_test and not (jr.check_notes && array['wrong_family_code', 'entered_twice', 'copy_of_october_2023'])
      and (p_from is null or jr.period_month >= p_from) and (p_to is null or jr.period_month <= p_to)
  ), t as (
    select id, family_id, cohort, group_name, case p_field when 'investment_use' then investment_use when 'payout_use' then sg_payout_use
      when 'why_income' then income_satisfaction_why when 'why_health' then sat_health_why when 'why_housing' then sat_housing_why
      when 'why_school' then sat_school_why when 'why_family_time' then sat_quality_time_why end txt from j where p_field not in ('businesses','goals','actions','support')
    union all select j.id, family_id, cohort, group_name, b.description from j join journal_businesses b on b.journal_id = j.id where p_field = 'businesses'
    union all select j.id, family_id, cohort, group_name, case p_field when 'goals' then o.goal else o.action end from j join journal_goals o on o.journal_id = j.id where p_field in ('goals','actions')
    union all select j.id, family_id, cohort, group_name, s.note from j join journal_support s on s.journal_id = j.id where p_field = 'support'
  ), a as (select * from t where btrim(coalesce(txt, '')) <> '')
  select case when cardinality(p_words) = 0 then
    jsonb_build_object('families_answering', (select count(distinct family_id) from a), 'common_words', coalesce((select jsonb_agg(jsonb_build_object('word', w, 'families', n) order by n desc, w) from (
      select w, count(distinct family_id) n from a, regexp_split_to_table(lower(txt), '[^a-z]+') w
      where length(w) > 3 and w not in ('that','this','with','have','from','they','them','were','their','been','will','some','which','when','because','also','able','more','very','what','other','month','family')
      group by w having count(distinct family_id) >= 5 order by n desc, w limit 70) x), '[]'))
  else
    jsonb_build_object('groups', coalesce((select jsonb_agg(jsonb_build_object('cohort', cohort, 'group', group_name, 'families_answering', ans, 'families_mentioning', hit) order by cohort, group_name) from (
      select cohort, group_name, count(distinct family_id) ans, count(distinct family_id) filter (where exists
        (select 1 from unnest(p_words) w where length(btrim(w)) > 2 and position(lower(btrim(w)) in lower(txt)) > 0)) hit
      from a group by cohort, group_name) x), '[]'))
  end into result;
  return result;
end $$;

revoke all on function public.explore_family_rows() from public, anon, authenticated;
revoke all on function public.explore_answer_counts(text, text[], date, date) from public, anon, authenticated;
grant execute on function public.explore_family_rows() to service_role;
grant execute on function public.explore_answer_counts(text, text[], date, date) to service_role;
