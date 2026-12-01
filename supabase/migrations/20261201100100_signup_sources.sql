-- Campaign attribution for sign-ups, without ad pixels or third-party cookies.
-- A visitor who lands with utm_* parameters gets a first-party cookie (lk_src, 30 days) holding only the campaign labels.
-- On their first sign-in the labels are stored once against the new account, and the cookie is cleared.
create table public.signup_sources (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source text, medium text, campaign text, content text, landing text,
  created_at timestamptz not null default now()
);
alter table public.signup_sources enable row level security;
-- No policies: written only by record_signup_source, read only by admins through admin_signup_sources.

create or replace function public.record_signup_source(p_source text, p_medium text, p_campaign text, p_content text, p_landing text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_created timestamptz;
begin
  if auth.uid() is null then return; end if;
  select created_at into v_created from auth.users where id = auth.uid();
  -- Only a genuinely new account (first day) is attributed; an existing user returning through an ad is not a sign-up.
  if v_created is null or v_created < now() - interval '1 day' then return; end if;
  insert into public.signup_sources(user_id, source, medium, campaign, content, landing)
  values (auth.uid(), left(nullif(p_source, ''), 80), left(nullif(p_medium, ''), 80), left(nullif(p_campaign, ''), 120),
          left(nullif(p_content, ''), 120), left(nullif(p_landing, ''), 200))
  on conflict (user_id) do nothing;
end $$;

create or replace function public.admin_signup_sources(p_days int default 30)
returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(json_agg(x order by x.signups desc), '[]'::json) from (
    select coalesce(s.source, '—') as source, coalesce(s.campaign, '—') as campaign, count(*) as signups,
           count(*) filter (where exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id
                                           where m.user_id = s.user_id and o.type = 'store')) as stores,
           count(*) filter (where exists (select 1 from public.memberships m join public.organizations o on o.id = m.org_id
                                           where m.user_id = s.user_id and o.type = 'creator')) as creators
      from public.signup_sources s
     where s.created_at > now() - make_interval(days => greatest(1, least(p_days, 365)))
     group by 1, 2) x);
end $$;

revoke all on function public.record_signup_source(text, text, text, text, text), public.admin_signup_sources(int) from public, anon;
grant execute on function public.record_signup_source(text, text, text, text, text), public.admin_signup_sources(int) to authenticated;
