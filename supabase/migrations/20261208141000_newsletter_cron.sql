-- Scheduler: every 30 minutes the database calls the edge function's /dispatch route,
-- which emails any new post found in blog/feed.json. The shared secret never leaves the DB.
create table if not exists public.newsletter_config (key text primary key, value text not null);
comment on table public.newsletter_config is 'MAUV Journal: configuração interna da newsletter (segredo do agendamento). Só service role.';
alter table public.newsletter_config enable row level security;
revoke all on public.newsletter_config from anon, authenticated;
insert into public.newsletter_config (key, value)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.newsletter_dispatch() returns bigint
language sql security definer set search_path = public, extensions, net as $$
  select net.http_post(
    url := 'https://udaeznhayvavpljhhfyw.supabase.co/functions/v1/newsletter/dispatch',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select value from public.newsletter_config where key = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$;
revoke all on function public.newsletter_dispatch() from public, anon, authenticated;

select cron.schedule('mauv-newsletter-dispatch', '*/30 * * * *', $$select public.newsletter_dispatch()$$);
