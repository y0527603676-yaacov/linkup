-- Email notifications for the events that need action or are worth knowing right away (sale, new partner, application,
-- approval, payout due/marked/confirmed/disputed, store connection problem). Sent from linkup.clearwise.me through Resend
-- (already listed as a processor in the privacy policy) by the `email` Edge Function. The API key is an Edge Function secret.
-- Service messages about the user's own account, not marketing; every email still carries a one-click way to turn them off.
-- Mirrors the push pipeline: a new notification wakes the sender (pg_net, asynchronous), a 5-minute retry picks up the rest.

alter table public.notifications add column if not exists email_claimed_at timestamptz;
-- Existing notifications are history: never email them retroactively.
update public.notifications set emailed_at = created_at where emailed_at is null;

create table public.email_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  token uuid not null unique default gen_random_uuid(),  -- unsubscribe link token, no sign-in needed
  updated_at timestamptz not null default now()
);
alter table public.email_prefs enable row level security;
-- No policies: read and written only through the functions below.

create function public.email_kinds() returns text[] language sql immutable set search_path = '' as $$
  select array['sale', 'first_sale', 'partner_joined', 'application_received', 'application_approved', 'application_rejected',
               'payout_due_soon', 'payout_overdue', 'payout_marked', 'payout_confirmed', 'payout_disputed', 'ops_alert']
$$;

create function public.email_pref_status()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('enabled', coalesce((select enabled from public.email_prefs where user_id = auth.uid()), true),
                           'email', (select email from auth.users where id = auth.uid()));
$$;

create function public.email_pref_set(p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  insert into public.email_prefs(user_id, enabled) values (auth.uid(), coalesce(p_enabled, true))
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
end $$;

-- From the link in an email: no sign-in, the token identifies the recipient. Returns whether a recipient was found.
create function public.email_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.email_prefs set enabled = false, updated_at = now() where token = p_token;
  return found;
end $$;

-- Claims pending notifications and returns them with recipients (members who did not turn emails off) and amounts.
-- A claim expires after 5 minutes for retry; notifications older than a day are not sent. Service role only.
create function public.email_pending(p_limit int default 40)
returns json language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  with c as (
    select n.id from public.notifications n
     where n.emailed_at is null and n.kind = any(public.email_kinds()) and n.created_at > now() - interval '1 day'
       and (n.email_claimed_at is null or n.email_claimed_at < now() - interval '5 minutes')
     order by n.created_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked),
  u as (update public.notifications n set email_claimed_at = now() from c where n.id = c.id returning n.id)
  select array_agg(id) into v_ids from u;
  -- Every recipient gets a preferences row (and so an unsubscribe token) on first email.
  insert into public.email_prefs(user_id)
  select distinct m.user_id from public.notifications n join public.memberships m on m.org_id = n.org_id
   where n.id = any(coalesce(v_ids, '{}'))
  on conflict (user_id) do nothing;
  return (select coalesce(json_agg(x), '[]'::json) from (
    select n.id, n.kind, n.org_id, o.type as org_type, o.name as org_name, coalesce(o.locale, 'he') as locale, n.payload,
           ord.currency, ord.base_minor as order_minor,
           (select l.amount_minor from public.commission_ledger l
              join public.attributions a on a.id = l.attribution_id
             where a.order_id = (n.payload ->> 'order_id')::uuid and l.party_role = 'creator' and l.entry_type = 'accrual'
             limit 1) as commission_minor,
           (select coalesce(json_agg(json_build_object('email', u.email, 'token', p.token)), '[]'::json)
              from public.memberships m
              join auth.users u on u.id = m.user_id
              join public.email_prefs p on p.user_id = m.user_id
             where m.org_id = n.org_id and p.enabled and coalesce(u.email, '') <> ''
               -- operations alerts go to platform admins only (they are delivered to an admin's activity)
               and (n.kind <> 'ops_alert' or exists (select 1 from public.platform_admins pa where pa.user_id = m.user_id))) as recipients
      from public.notifications n
      join public.organizations o on o.id = n.org_id
      left join public.orders ord on ord.id = case when n.payload ? 'order_id' then (n.payload ->> 'order_id')::uuid end
     where n.id = any(coalesce(v_ids, '{}'))
     order by n.created_at) x);
end $$;

create function public.email_done(p_notification_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.notifications set emailed_at = now() where id = any(coalesce(p_notification_ids, '{}')) and emailed_at is null;
$$;

revoke all on function public.email_pending(int), public.email_done(uuid[]) from public, anon, authenticated;
grant execute on function public.email_pending(int), public.email_done(uuid[]) to service_role;
revoke all on function public.email_pref_status(), public.email_pref_set(boolean) from public, anon;
grant execute on function public.email_pref_status(), public.email_pref_set(boolean) to authenticated;
revoke all on function public.email_unsubscribe(uuid) from public;
grant execute on function public.email_unsubscribe(uuid) to anon, authenticated;

-- Wake the sender right away (asynchronous HTTP; the insert never waits for it). Same scheduler token as push.
create function public.notifications_wake_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := public.setting_text('functions_base_url') || '/email',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-linkup-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_token')),
    body := '{}'::jsonb);
  return null;
exception when others then
  return null; -- email is best-effort; never block a notification
end $$;

create trigger notifications_wake_email after insert on public.notifications
  for each row when (new.kind = any(public.email_kinds())) execute function public.notifications_wake_email();

select cron.schedule('email-retry', '*/5 * * * *', $$
  select net.http_post(
    url := public.setting_text('functions_base_url') || '/email',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-linkup-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_token')),
    body := '{}'::jsonb)
  where exists (select 1 from public.notifications n
                 where n.emailed_at is null and n.kind = any(public.email_kinds()) and n.created_at > now() - interval '1 day'
                   and (n.email_claimed_at is null or n.email_claimed_at < now() - interval '5 minutes'));
$$);
