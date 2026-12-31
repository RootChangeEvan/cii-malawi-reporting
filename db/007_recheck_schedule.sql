-- Runs the recheck every day at 05:00 UTC (7 in the morning in Malawi). On a day
-- with no new figures it does nothing and costs nothing.
-- Apply after the function is deployed. To stop it: select cron.unschedule('cii-recheck');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('cii-recheck', '0 5 * * *', $$
  select net.http_post(
    url := 'https://uocukefbdkutcgksanwz.supabase.co/functions/v1/cii-explore',
    body := jsonb_build_object('action', 'recheck', 'token', (select token from public.explore_access where name = 'Automatic recheck' and active)))
$$);
