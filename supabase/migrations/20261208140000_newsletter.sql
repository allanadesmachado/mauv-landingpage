-- MAUV newsletter: subscribers (double opt-in) and a log of posts already emailed.
-- Only the edge function (service role) reads or writes these tables.

create table if not exists public.newsletter_subscribers (
  id               uuid primary key default gen_random_uuid(),
  email            text not null unique check (email = lower(email) and length(email) <= 254),
  status           text not null default 'pending' check (status in ('pending', 'confirmed', 'unsubscribed')),
  token            uuid not null unique default gen_random_uuid(),
  source           text,
  created_at       timestamptz not null default now(),
  confirm_sent_at  timestamptz,
  confirmed_at     timestamptz,
  unsubscribed_at  timestamptz
);
comment on table public.newsletter_subscribers is 'MAUV Journal newsletter: e-mails inscritos (double opt-in). Acesso só pela edge function newsletter.';

create table if not exists public.newsletter_posts (
  slug        text primary key,
  title       text not null,
  url         text not null,
  status      text not null check (status in ('sending', 'sent', 'skipped', 'baseline')),
  recipients  integer not null default 0,
  failures    integer not null default 0,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
comment on table public.newsletter_posts is 'MAUV Journal: posts que já passaram pelo envio da newsletter (evita enviar duas vezes).';

alter table public.newsletter_subscribers enable row level security;
alter table public.newsletter_posts enable row level security;
revoke all on public.newsletter_subscribers from anon, authenticated;
revoke all on public.newsletter_posts from anon, authenticated;

create index if not exists newsletter_subscribers_status_idx on public.newsletter_subscribers (status);
