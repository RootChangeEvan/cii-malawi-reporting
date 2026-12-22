-- Explore the Evidence: who may ask, what was asked, and the insight log.
-- Nothing here is readable with the publishable key. Only the Edge Function
-- cii-explore (server key) reads and writes these tables. Group-level findings
-- only: no family names, phone numbers or single-family details.

-- One private link per team member: explore.html#k=<token>. These are separate
-- from the journal links, so they never open a family's journal.
-- To turn a link off, set active = false.
create table public.explore_access (
  id          serial primary key,
  name        text not null,
  token       text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.explore_questions (
  id             bigserial primary key,
  asked_at       timestamptz not null default now(),
  access_id      int references public.explore_access(id) on delete set null,
  question       text not null,
  answer         text,
  figures        jsonb not null default '[]',   -- the lookups behind the answer
  error          text,
  model          text,
  input_tokens   int,
  output_tokens  int
);
create index on public.explore_questions (asked_at);

-- status: 'New' = written by the assistant and not yet checked by a person.
-- notes keeps every correction: [{date, by, text}]. Figures are never quietly replaced.
create table public.insights (
  no            serial primary key,
  title         text not null,
  theme         text not null default 'Other',
  question      text not null,
  found         text not null,
  evidence      text not null,
  would_change  text not null,
  linked        int[] not null default '{}',
  how_sure      text not null default 'Low' check (how_sure in ('Low','Medium','High')),
  status        text not null default 'New' check (status in ('New','Lead','Confirmed','Revised','Dropped')),
  notes         jsonb not null default '[]',
  question_id   bigint references public.explore_questions(id) on delete set null,
  updates_no    int references public.insights(no) on delete set null,   -- a suggested change to an existing insight
  last_checked  date not null default current_date,
  created_at    timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['explore_access','explore_questions','insights'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant all on public.explore_access, public.explore_questions, public.insights to service_role;
grant usage, select on sequence public.explore_access_id_seq, public.explore_questions_id_seq, public.insights_no_seq to service_role;
