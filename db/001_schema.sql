-- =====================================================================
-- Malawi CII reporting system - database schema (stage 1)
-- Target: a NEW Supabase project, separate from STAR / Carter Center.
-- Run once in the Supabase SQL editor (or as a migration).
--
-- Design:
--   * One journal per family per month (unique family + month).
--   * Names, villages and phone numbers live ONLY in `families`, which
--     only signed-in admins can read. Journals use family_id / code.
--   * Household members are stored without names.
--   * Who fills in the form: families themselves, using their own link
--     (family access token), and volunteer coordinators, using their own
--     link (coordinator access token), which opens journals for any family
--     in the coordinator's assigned groups. Links are sent over WhatsApp.
--   * The public (publishable) key can only call the functions below, and
--     every one of them needs a valid family or coordinator token (or an
--     admin sign-in). Without a token nothing is readable or writable.
--   * Submissions are idempotent: the phone generates the journal id, so a
--     retried send after a dropped connection is stored once.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- groups
create table public.groups (
  id            serial primary key,
  cohort        smallint not null check (cohort between 1 and 20),
  name          text not null unique,
  start_month   date not null,               -- first month of journals
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- ----------------------------------------------------------------- staff
-- People who use the admin panel or enter journals for families.
create table public.staff (
  id            serial primary key,
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  name          text not null,
  role          text not null check (role in ('admin','facilitator','data_entry')),
  phone         text,
  whatsapp      boolean not null default true,
  -- Secret in a coordinator's form link. Rotate by setting a new value.
  access_token  text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Coordinator <-> group assignments. A coordinator can open journals for
-- every family in these groups and gets that group's WhatsApp reminders.
create table public.group_contacts (
  group_id  int not null references public.groups(id) on delete cascade,
  staff_id  int not null references public.staff(id) on delete cascade,
  primary key (group_id, staff_id)
);

-- -------------------------------------------------------------- families
-- PERSONAL DATA. Admin-only.
create table public.families (
  id                  uuid primary key default gen_random_uuid(),
  family_code         text not null unique,
  group_id            int not null references public.groups(id),
  joined_on           date not null,
  left_on             date,
  contact_name        text,
  village             text,
  group_village_head  text,
  phone               text,
  whatsapp            boolean not null default true,
  -- Secret used in a family's own form link if families submit directly.
  access_token        text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  created_at          timestamptz not null default now()
);
create index on public.families (group_id);

-- -------------------------------------------------------------- journals
create table public.journals (
  id                    uuid primary key,          -- generated on the phone
  family_id             uuid not null references public.families(id),
  period_month          date not null check (extract(day from period_month) = 1),
  language              text not null default 'en' check (language in ('en','ny')),
  filled_by_role        text check (filled_by_role in ('family','coordinator','staff')),
  entered_by_staff_id   int references public.staff(id),
  client_started_at     timestamptz,
  client_saved_at       timestamptz,               -- when it was finished on the phone
  received_at           timestamptz not null default now(),
  replaced_count        int not null default 0,

  -- household totals (computed by the form from household_members; kept
  -- here so the dashboard does not need to re-add rows)
  household_size        smallint check (household_size between 0 and 40),
  female_count          smallint check (female_count >= 0),
  male_count            smallint check (male_count >= 0),
  monthly_income        numeric(14,2) check (monthly_income >= 0),

  income_satisfaction       smallint check (income_satisfaction between 0 and 10),
  income_satisfaction_why   text,

  has_business          boolean,

  -- savings
  saves                 boolean,
  savings_amount        numeric(14,2) check (savings_amount >= 0),
  save_bank             boolean not null default false,
  save_coop             boolean not null default false,
  save_group            boolean not null default false,
  save_home             boolean not null default false,
  sg_monthly_contribution numeric(14,2) check (sg_monthly_contribution >= 0),
  sg_months             smallint check (sg_months >= 0),
  sg_payout             numeric(14,2) check (sg_payout >= 0),
  sg_payout_use         text,

  -- debt
  has_debt              boolean,
  debt_amount           numeric(14,2) check (debt_amount >= 0),
  debt_types            text[] not null default '{}',
  -- allowed: vsl, mortgage, moneylender, bank, microfinance, school, family_friends, other
  debt_other            text,

  -- housing
  housing_tenure        text check (housing_tenure in ('owned','rented','rent_free','other')),
  housing_tenure_other  text,
  housing_payment       numeric(14,2) check (housing_payment >= 0),

  -- 0-10 scores
  sat_housing           smallint check (sat_housing between 0 and 10),
  sat_housing_why       text,
  sat_health            smallint check (sat_health between 0 and 10),
  sat_health_why        text,
  sat_school            smallint check (sat_school between 0 and 10),
  sat_school_why        text,
  sat_grades            smallint check (sat_grades between 0 and 10),
  sat_passing           smallint check (sat_passing between 0 and 10),
  sat_quality_time      smallint check (sat_quality_time between 0 and 10),
  sat_quality_time_why  text,

  -- CII cash investment (only in months a payment was received)
  investment_received   boolean,
  investment_number     smallint check (investment_number between 1 and 5),
  investment_use        text,

  unique (family_id, period_month)
);
create index on public.journals (period_month);

create table public.journal_members (
  journal_id            uuid not null references public.journals(id) on delete cascade,
  position              smallint not null,
  relation              text,     -- main_contact, spouse, child, grandchild, parent, sibling, other_relative, other
  sex                   text check (sex in ('female','male')),
  age                   smallint check (age between 0 and 120),
  education             text check (education in ('under_school_age','none','nursery','primary','secondary','technical')),
  income_formal_emp     numeric(14,2) check (income_formal_emp >= 0),
  income_informal_emp   numeric(14,2) check (income_informal_emp >= 0),
  income_formal_bus     numeric(14,2) check (income_formal_bus >= 0),
  income_informal_bus   numeric(14,2) check (income_informal_bus >= 0),
  primary key (journal_id, position)
);

create table public.journal_businesses (
  journal_id        uuid not null references public.journals(id) on delete cascade,
  position          smallint not null,
  description       text,
  income            numeric(14,2) check (income >= 0),
  employees         smallint check (employees >= 0),
  satisfaction      smallint check (satisfaction between 0 and 10),
  satisfaction_why  text,
  primary key (journal_id, position)
);

create table public.journal_support (
  journal_id   uuid not null references public.journals(id) on delete cascade,
  direction    text not null check (direction in ('received','given')),
  source       text not null check (source in ('family','cii_group','friends','faith','ngo','government','school_committee')),
  frequency    text check (frequency in ('once','few','weekly','daily')),
  kind         text check (kind in ('in_kind','cash','both')),
  amount       numeric(14,2) check (amount >= 0),
  importance   smallint check (importance between 0 and 10),  -- received only
  note         text,
  primary key (journal_id, direction, source)
);

create table public.journal_goals (
  journal_id  uuid not null references public.journals(id) on delete cascade,
  horizon     text not null check (horizon in ('short','long')),
  position    smallint not null,
  goal        text not null,
  action      text,   -- what was done this month toward this goal
  primary key (journal_id, horizon, position)
);

-- ----------------------------------------------------- pipeline errors
create table public.pipeline_errors (
  id           bigserial primary key,
  occurred_at  timestamptz not null default now(),
  source       text not null,
  journal_id   uuid,
  message      text
);

-- =====================================================================
-- Row level security: on everywhere. Only admins read tables directly.
-- =====================================================================
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff
                 where auth_user_id = auth.uid() and active and role = 'admin');
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where auth_user_id = auth.uid() and active);
$$;

do $$
declare t text;
begin
  foreach t in array array['groups','staff','group_contacts','families','journals',
                           'journal_members','journal_businesses','journal_support',
                           'journal_goals','pipeline_errors']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy admin_all on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- =====================================================================
-- Functions the form calls with the publishable key
-- =====================================================================

-- Who is this token? Returns the family (family link) or the coordinator
-- (coordinator link). Internal helper; not callable with the public key.
create or replace function public.token_can_access(p_token text, p_family families)
returns boolean language sql stable security definer set search_path = public as $$
  select is_admin()
      or (p_token is not null and p_token = p_family.access_token)
      or exists (select 1 from staff s join group_contacts gc on gc.staff_id = s.id
                 where s.active and s.access_token = p_token
                   and gc.group_id = p_family.group_id);
$$;
revoke all on function public.token_can_access(text, families) from public;

-- What the form shows after opening a link: for a family link, that one
-- family; for a coordinator link, every current family in their groups
-- (codes and group names only - no names or phone numbers).
create or replace function public.form_roster(p_token text)
returns table (cohort smallint, group_name text, family_code text, link_type text, coordinator text)
language sql stable security definer set search_path = public as $$
  select g.cohort, g.name, f.family_code, 'family'::text, null::text
  from families f join groups g on g.id = f.group_id
  where f.access_token = p_token
  union all
  select g.cohort, g.name, f.family_code, 'coordinator', s.name
  from staff s
  join group_contacts gc on gc.staff_id = s.id
  join groups g on g.id = gc.group_id and g.active
  join families f on f.group_id = g.id
  where s.active and s.access_token = p_token
    and (f.left_on is null or f.left_on >= current_date - 31)
  order by 1, 2, 3;
$$;

-- Last journal for pre-fill (household members, goals, savings group).
create or replace function public.journal_prefill(p_family_code text, p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare fam families; j journals; result jsonb;
begin
  select * into fam from families where family_code = p_family_code;
  if fam.id is null or not token_can_access(p_token, fam) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into j from journals where family_id = fam.id
    order by period_month desc limit 1;
  if j.id is null then return jsonb_build_object('family_code', p_family_code); end if;
  select jsonb_build_object(
    'family_code', p_family_code,
    'last_month', to_char(j.period_month, 'YYYY-MM'),
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'journal_id' order by position)
                         from journal_members m where m.journal_id = j.id), '[]'),
    'businesses', coalesce((select jsonb_agg(jsonb_build_object('description', b.description) order by position)
                         from journal_businesses b where b.journal_id = j.id), '[]'),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('horizon', g.horizon, 'goal', g.goal) order by horizon, position)
                         from journal_goals g where g.journal_id = j.id), '[]'),
    'save_group', j.save_group,
    'sg_monthly_contribution', j.sg_monthly_contribution,
    'sg_months', j.sg_months,
    'housing_tenure', j.housing_tenure
  ) into result;
  return result;
end $$;

-- Submit (or replace) one journal. Body = the JSON the form builds.
-- Idempotent on journal id; a second journal for the same family+month
-- replaces the first (the form warns before this happens).
create or replace function public.submit_journal(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  fam families; jid uuid; month date; existing uuid; staff_id int; r jsonb; i int;
  num  constant text := '^[0-9]+(\.[0-9]+)?$';
begin
  jid   := (p->>'id')::uuid;
  month := to_date(p->>'period_month' || '-01', 'YYYY-MM-DD');
  select * into fam from families where family_code = p->>'family_code';
  if fam.id is null then raise exception 'unknown family code' using errcode = '22023'; end if;
  if not token_can_access(p->>'access_token', fam) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if month > date_trunc('month', current_date)::date then
    raise exception 'month is in the future' using errcode = '22023';
  end if;

  -- same id already stored = a retried send: report success, do nothing
  if exists (select 1 from journals where id = jid) then
    return jsonb_build_object('status','duplicate','id',jid);
  end if;

  select id into existing from journals where family_id = fam.id and period_month = month;
  if existing is not null then delete from journals where id = existing; end if;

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
    case when existing is null then 0 else 1 end,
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

  return jsonb_build_object('status', case when existing is null then 'stored' else 'replaced' end, 'id', jid);
end $$;

-- Which months has this family already sent? (form warning, coordinator list)
create or replace function public.journals_sent(p_token text)
returns table (family_code text, period_month text)
language sql stable security definer set search_path = public as $$
  select f.family_code, to_char(j.period_month, 'YYYY-MM')
  from journals j join families f on f.id = j.family_id
  where token_can_access(p_token, f)
    and j.period_month >= (date_trunc('month', current_date) - interval '3 months');
$$;

revoke all on function public.journal_prefill(text, text) from public;
revoke all on function public.submit_journal(jsonb) from public;
revoke all on function public.form_roster(text) from public;
revoke all on function public.journals_sent(text) from public;
grant execute on function public.form_roster(text)             to anon, authenticated;
grant execute on function public.journal_prefill(text, text)  to anon, authenticated;
grant execute on function public.submit_journal(jsonb)         to anon, authenticated;
grant execute on function public.journals_sent(text)           to anon, authenticated;

-- =====================================================================
-- Dashboard summary (stage 3 reads this). Group x month, same measures as
-- the compiled 2023-2025 spreadsheet, plus medians. Any group-month with
-- fewer than 5 journals returns counts only, so no family can be singled out.
-- =====================================================================
create or replace function public.group_month_summary()
returns table (
  cohort smallint, group_name text, month date, families int, roster int,
  people int, avg_household_size numeric, female int, male int,
  families_saving int, avg_savings numeric, families_with_debt int, avg_debt numeric,
  avg_income numeric, median_income numeric, avg_income_satisfaction numeric,
  avg_sat_housing numeric, avg_sat_health numeric, avg_sat_school numeric,
  avg_sat_grades numeric, avg_sat_quality_time numeric,
  housing_owned int, housing_rented int, housing_rent_free int)
language sql stable security definer set search_path = public as $$
  with j as (
    select g.cohort, g.name, g.id gid, jr.* from journals jr
    join families f on f.id = jr.family_id join groups g on g.id = f.group_id
  ), agg as (
    select cohort, name, gid, period_month, count(*)::int n,
      sum(household_size)::int people, round(avg(household_size),2) ahs,
      sum(female_count)::int fem, sum(male_count)::int mal,
      count(*) filter (where saves)::int fs, round(avg(savings_amount) filter (where saves)) asv,
      count(*) filter (where has_debt)::int fd, round(avg(debt_amount) filter (where has_debt)) ad,
      round(avg(monthly_income)) ai,
      round((percentile_cont(0.5) within group (order by monthly_income))::numeric) mi,
      round(avg(income_satisfaction),2) ais,
      round(avg(sat_housing),2) a1, round(avg(sat_health),2) a2, round(avg(sat_school),2) a3,
      round(avg(sat_grades),2) a4, round(avg(sat_quality_time),2) a5,
      count(*) filter (where housing_tenure='owned')::int ho,
      count(*) filter (where housing_tenure='rented')::int hr,
      count(*) filter (where housing_tenure='rent_free')::int hf
    from j group by cohort, name, gid, period_month
  )
  select a.cohort, a.name, a.period_month, a.n,
    (select count(*)::int from families f where f.group_id = a.gid
       and f.joined_on <= (a.period_month + interval '1 month - 1 day')
       and (f.left_on is null or f.left_on >= a.period_month)),
    case when a.n >= 5 then a.people end, case when a.n >= 5 then a.ahs end,
    case when a.n >= 5 then a.fem end, case when a.n >= 5 then a.mal end,
    case when a.n >= 5 then a.fs end, case when a.n >= 5 then a.asv end,
    case when a.n >= 5 then a.fd end, case when a.n >= 5 then a.ad end,
    case when a.n >= 5 then a.ai end, case when a.n >= 5 then a.mi end,
    case when a.n >= 5 then a.ais end,
    case when a.n >= 5 then a.a1 end, case when a.n >= 5 then a.a2 end,
    case when a.n >= 5 then a.a3 end, case when a.n >= 5 then a.a4 end,
    case when a.n >= 5 then a.a5 end,
    case when a.n >= 5 then a.ho end, case when a.n >= 5 then a.hr end,
    case when a.n >= 5 then a.hf end
  from agg a order by a.cohort, a.name, a.period_month;
$$;
revoke all on function public.group_month_summary() from public;
grant execute on function public.group_month_summary() to anon, authenticated;

-- =====================================================================
-- Seed: the 12 known groups (start months from the 2023-2025 reports).
-- Families are loaded separately from the roster (personal data).
-- =====================================================================
insert into public.groups (cohort, name, start_month) values
  (1,'Tadala','2023-06-01'),(1,'Tithandizane','2023-06-01'),(1,'Mwaiwathu','2023-06-01'),(1,'Tizidalire','2023-06-01'),
  (2,'Mbembesya','2024-06-01'),(2,'Tikondane','2024-06-01'),(2,'Chisamba','2024-06-01'),(2,'Matiti','2024-06-01'),
  (3,'Chapola','2025-06-01'),(3,'Namahiya','2025-06-01'),(3,'Semani','2025-06-01'),(3,'Sonkho','2025-06-01');

-- Supabase grants EXECUTE on new functions to anon and authenticated by
-- default. Take it back from the internal helpers.
revoke all on function public.token_can_access(text, public.families) from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;
