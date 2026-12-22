-- Fixes from the December 2026 code review. Safe to run on the live database
-- before or after the new form goes live. Adds one table and two functions, and
-- replaces submit_journal and dashboard_rows. Changes no stored journals.

-- ------------------------------------------------- replaced versions kept
-- When a journal is sent again for the same family and month, the earlier
-- version is kept here. Admin-only, like the journals themselves.
create table if not exists public.journals_replaced (
  journal_id    uuid primary key,
  family_id     uuid not null references public.families(id),
  period_month  date not null,
  received_at   timestamptz,
  replaced_at   timestamptz not null default now(),
  answers       jsonb not null
);
create index if not exists journals_replaced_family_idx on public.journals_replaced (family_id, period_month);
alter table public.journals_replaced enable row level security;
revoke all on public.journals_replaced from anon;
drop policy if exists admin_all on public.journals_replaced;
create policy admin_all on public.journals_replaced for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- One journal with all its parts as JSON. Internal helper.
create or replace function public.journal_json(p_journal journals) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p_journal) || jsonb_build_object(
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'journal_id' - 'position' order by m.position)
                         from journal_members m where m.journal_id = p_journal.id), '[]'),
    'businesses', coalesce((select jsonb_agg(to_jsonb(b) - 'journal_id' - 'position' order by b.position)
                         from journal_businesses b where b.journal_id = p_journal.id), '[]'),
    'support', coalesce((select jsonb_agg(to_jsonb(s) - 'journal_id')
                         from journal_support s where s.journal_id = p_journal.id), '[]'),
    'goals', coalesce((select jsonb_agg(to_jsonb(g) - 'journal_id' order by g.horizon, g.position)
                         from journal_goals g where g.journal_id = p_journal.id), '[]'));
$$;
revoke all on function public.journal_json(journals) from public, anon, authenticated;

-- The answers already sent for one family and month, so the form can reopen
-- them for a correction. Null if none. Same access check as sending.
create or replace function public.journal_answers(p_family_code text, p_token text, p_month text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare fam families; j journals;
begin
  select * into fam from families where family_code = p_family_code;
  if fam.id is null or not token_can_access(p_token, fam) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into j from journals
   where family_id = fam.id and period_month = to_date(p_month || '-01', 'YYYY-MM-DD');
  if j.id is null then return null; end if;
  return journal_json(j) - array['id','family_id','period_month','language','entered_by_staff_id',
    'client_started_at','client_saved_at','received_at','replaced_count'];
end $$;
revoke all on function public.journal_answers(text, text, text) from public;
grant execute on function public.journal_answers(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------- submit_journal
-- Changes: refuses months older than the form allows, uses Malawi's date,
-- keeps the replaced version, and ignores an old version that arrives late.
create or replace function public.submit_journal(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  fam families; jid uuid; month date; this_month date; existing journals; staff_id int; r jsonb; i int;
begin
  jid   := (p->>'id')::uuid;
  month := to_date(p->>'period_month' || '-01', 'YYYY-MM-DD');
  select * into fam from families where family_code = p->>'family_code';
  if fam.id is null then raise exception 'unknown family code' using errcode = '22023'; end if;
  if not token_can_access(p->>'access_token', fam) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Months are Malawi months, not UTC. The form offers this month and the three
  -- before it; two more are allowed for journals that waited a long time for signal.
  this_month := date_trunc('month', now() at time zone 'Africa/Blantyre')::date;
  if month > this_month then
    raise exception 'month is in the future' using errcode = '22023';
  end if;
  if month < this_month - interval '5 months' then
    raise exception 'month is too long ago' using errcode = '22023';
  end if;

  -- one send at a time per family, so two phones can't collide
  perform 1 from families where id = fam.id for update;

  -- same id already stored = a retried send: report success, do nothing
  -- (or an old version arriving late, after a newer one replaced it)
  if exists (select 1 from journals where id = jid)
     or exists (select 1 from journals_replaced where journal_id = jid) then
    return jsonb_build_object('status','duplicate','id',jid);
  end if;

  select * into existing from journals where family_id = fam.id and period_month = month;
  if existing.id is not null then
    insert into journals_replaced (journal_id, family_id, period_month, received_at, answers)
      values (existing.id, existing.family_id, existing.period_month, existing.received_at, journal_json(existing));
    delete from journals where id = existing.id;
  end if;

  select s.id into staff_id from staff s
   where s.access_token = p->>'access_token' or s.auth_user_id = auth.uid() limit 1;

  insert into journals (
    id, family_id, period_month, language, filled_by_role, entered_by_staff_id,
    client_started_at, client_saved_at, replaced_count,
    household_size, female_count, male_count, monthly_income,
    income_satisfaction, income_satisfaction_why, has_business,
    saves, savings_amount, save_bank, save_coop, save_group, save_home,
    sg_monthly_contribution, sg_months, sg_payout, sg_payout_use,
    has_debt, debt_amount, debt_types, debt_other,
    housing_tenure, housing_tenure_other, housing_payment,
    sat_housing, sat_housing_why, sat_health, sat_health_why, sat_school, sat_school_why,
    sat_grades, sat_passing, sat_quality_time, sat_quality_time_why,
    investment_received, investment_number, investment_use)
  values (
    jid, fam.id, month, coalesce(p->>'language','en'), p->>'filled_by_role', staff_id,
    (p->>'client_started_at')::timestamptz, (p->>'client_saved_at')::timestamptz,
    case when existing.id is null then 0 else existing.replaced_count + 1 end,
    (p->>'household_size')::smallint, (p->>'female_count')::smallint, (p->>'male_count')::smallint,
    (p->>'monthly_income')::numeric,
    (p->>'income_satisfaction')::smallint, p->>'income_satisfaction_why', (p->>'has_business')::boolean,
    (p->>'saves')::boolean, (p->>'savings_amount')::numeric,
    coalesce((p->>'save_bank')::boolean,false), coalesce((p->>'save_coop')::boolean,false),
    coalesce((p->>'save_group')::boolean,false), coalesce((p->>'save_home')::boolean,false),
    (p->>'sg_monthly_contribution')::numeric, (p->>'sg_months')::smallint,
    (p->>'sg_payout')::numeric, p->>'sg_payout_use',
    (p->>'has_debt')::boolean, (p->>'debt_amount')::numeric,
    coalesce(array(select jsonb_array_elements_text(p->'debt_types')), '{}'), p->>'debt_other',
    p->>'housing_tenure', p->>'housing_tenure_other', (p->>'housing_payment')::numeric,
    (p->>'sat_housing')::smallint, p->>'sat_housing_why', (p->>'sat_health')::smallint, p->>'sat_health_why',
    (p->>'sat_school')::smallint, p->>'sat_school_why', (p->>'sat_grades')::smallint,
    (p->>'sat_passing')::smallint, (p->>'sat_quality_time')::smallint, p->>'sat_quality_time_why',
    (p->>'investment_received')::boolean, (p->>'investment_number')::smallint, p->>'investment_use');

  i := 0;
  for r in select * from jsonb_array_elements(coalesce(p->'members','[]')) loop
    i := i + 1;
    insert into journal_members values (jid, i, r->>'relation', r->>'sex', (r->>'age')::smallint,
      r->>'education', (r->>'income_formal_emp')::numeric, (r->>'income_informal_emp')::numeric,
      (r->>'income_formal_bus')::numeric, (r->>'income_informal_bus')::numeric);
  end loop;

  i := 0;
  for r in select * from jsonb_array_elements(coalesce(p->'businesses','[]')) loop
    i := i + 1;
    insert into journal_businesses values (jid, i, r->>'description', (r->>'income')::numeric,
      (r->>'employees')::smallint, (r->>'satisfaction')::smallint, r->>'satisfaction_why');
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'support','[]')) loop
    insert into journal_support values (jid, r->>'direction', r->>'source', r->>'frequency',
      r->>'kind', (r->>'amount')::numeric, (r->>'importance')::smallint, r->>'note');
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p->'goals','[]')) loop
    insert into journal_goals values (jid, r->>'horizon', (r->>'position')::smallint,
      r->>'goal', r->>'action');
  end loop;

  return jsonb_build_object('status', case when existing.id is null then 'stored' else 'replaced' end, 'id', jid);
end $$;

-- ---------------------------------------------------------- dashboard_rows
-- Changes: income by source now follows the 2023-2025 reports: the average per
-- earner in each family, across the families that have that kind of income.
-- (It was across all families, so it could not be compared with the reports.)
-- Averages that cover only some families (debt, income by source) need at least
-- 5 of those families, so one family's amount can't be read from the page.
create or replace function public.dashboard_rows(p_include_test boolean default false)
returns table (
  cohort smallint, group_name text, month date, source text, families int, roster int,
  people int, avg_household_size numeric, female int, male int,
  families_saving int, avg_savings numeric, families_with_debt int, avg_debt numeric,
  avg_income numeric, median_income numeric, income_satisfaction numeric,
  inc_informal_emp numeric, inc_informal_bus numeric, inc_formal_emp numeric, inc_formal_bus numeric,
  ppl_informal_emp int, ppl_informal_bus int, ppl_formal_emp int, ppl_formal_bus int,
  housing_owned int, housing_rented int, housing_rent_free int,
  sat_housing numeric, sat_health numeric, sat_school numeric, sat_grades numeric, sat_quality_time numeric)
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
      round(avg(jr.sat_grades),2) s4, round(avg(jr.sat_quality_time),2) s5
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
    case when l.n >= 5 then l.s4 end, case when l.n >= 5 then l.s5 end
  from live l join groups g on g.id = l.group_id
  where p_include_test or not g.is_test
  order by 1, 2, 3;
$$;
