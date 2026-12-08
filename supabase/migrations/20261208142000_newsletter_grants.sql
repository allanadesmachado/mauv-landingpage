-- This project does not grant table privileges to service_role by default.
grant select, insert, update, delete on public.newsletter_subscribers, public.newsletter_posts to service_role;
grant select on public.newsletter_config to service_role;
