-- Duosell Partners — שלב 3: סוכנויות משפיענים.
-- עקרונות שאושרו: המשפיען עצמאי; ייצוג רק בהסכמה מפורשת שלו; שקיפות מלאה של אחוז הסוכנות; יציאה קלה בכל רגע.
-- עמלת הסוכנות נלקחת מעמלת המשפיען ולא מהחנות, ובלי רטרואקטיביות. Duosell לא מחזיקה כסף:
-- החנות משלמת למשפיען כמו היום, והמערכת מציגה לשני הצדדים דוח שקוף של חלק הסוכנות.
-- כניסה סגורה לציבור (אותו שער של השותפים), ורק הנהלת Duosell מאשרת סוכנות.

insert into public.app_settings(key, value) values
  ('agency_wind_down_days', '30'),     -- אחרי יציאה: עד מתי שיתופי פעולה קיימים עוד מזכים את הסוכנות
  ('agency_high_split_bps', '3000')    -- מעל זה: אזהרה ואישור נוסף של המשפיען
on conflict (key) do nothing;

-- מסלול 'agency' בטבלת המסלולים: אותו מסך אישור, הקפאה וסיום של השותפים
alter table public.partner_tracks drop constraint if exists partner_tracks_track_check;
alter table public.partner_tracks add constraint partner_tracks_track_check check (track in ('referral', 'technology', 'agency'));

create table public.agency_creators (
  id uuid primary key default gen_random_uuid(),
  agency_org_id uuid not null references public.organizations(id),
  creator_org_id uuid not null references public.organizations(id),
  split_bps int not null check (split_bps between 0 and 5000),
  status text not null default 'invited' check (status in ('invited', 'active', 'declined', 'cancelled', 'ended')),
  invited_by uuid,
  invited_at timestamptz not null default now(),
  accepted_by uuid,
  accepted_at timestamptz,
  high_split_ack boolean not null default false,
  ended_at timestamptz,
  ended_by_side text check (ended_by_side in ('creator', 'agency', 'admin')),
  end_reason text check (char_length(end_reason) <= 500),
  wind_down_until timestamptz,
  check (agency_org_id <> creator_org_id)
);
-- משפיען מיוצג בידי סוכנות אחת לכל היותר בכל רגע; הזמנה פתוחה אחת לכל זוג
create unique index agency_creators_one_active on public.agency_creators(creator_org_id) where status = 'active';
create unique index agency_creators_open_pair on public.agency_creators(agency_org_id, creator_org_id) where status in ('invited', 'active');
alter table public.agency_creators enable row level security;

-- הסוכנות מנהלת בשם המשפיען רק כל עוד הייצוג פעיל. יציאה מבטלת גישה מיד.
create function public.agency_can_manage(p_agency uuid, p_creator uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.agency_creators where agency_org_id = p_agency and creator_org_id = p_creator and status = 'active')
     and exists (select 1 from public.partner_tracks where org_id = p_agency and track = 'agency' and status = 'active');
$$;

-- דוח שקוף: עמלת המשפיען שאושרה, וחלק הסוכנות ממנה. רק מכירות מתחילת הייצוג (בלי רטרואקטיביות).
-- אחרי יציאה: רק שיתופי פעולה שהתחילו לפני היציאה, ורק מכירות עד תאריך הסיום.
create function public.agency_link_statement(p_link uuid) returns json
language sql stable security definer set search_path = '' as $$
  with k as (select * from public.agency_creators where id = p_link),
  s as (
    select l.currency, sum(l.amount_minor) as commission
      from k join public.attributions a on a.creator_org_id = k.creator_org_id
      join public.orders o on o.id = a.order_id
      join public.agreement_versions v on v.id = a.agreement_version_id
      join public.agreements g on g.id = v.agreement_id
      join public.commission_ledger l on l.attribution_id = a.id and l.party_role = 'creator' and l.state = 'approved'
     where k.accepted_at is not null and o.order_created_at >= k.accepted_at
       and (k.ended_at is null or (g.created_at < k.ended_at and o.order_created_at < k.wind_down_until))
     group by l.currency)
  select coalesce(json_agg(json_build_object('currency', s.currency, 'commission', s.commission,
                                              'agency_share', floor(s.commission::numeric * k.split_bps / 10000)::bigint)), '[]')
    from s, k;
$$;

-- בקשת הצטרפות של סוכנות. סגור לציבור כמו השותפים.
create function public.agency_apply(p_name text, p_website_url text, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not (public.setting_bool('partners_open') or public.is_platform_admin()
          or exists (select 1 from public.signup_allowlist s join auth.users u on lower(u.email) = lower(s.email) where u.id = v_uid)) then
    raise exception 'partners_closed' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 or char_length(btrim(p_name)) > 80 then raise exception 'invalid_name' using errcode = '22023'; end if;
  select o.id into v_id from public.organizations o join public.memberships m on m.org_id = o.id
   where o.type = 'agency' and m.user_id = v_uid limit 1;
  if v_id is null then
    if (select count(*) from public.memberships where user_id = v_uid) >= 10 then raise exception 'too_many_orgs' using errcode = '54000'; end if;
    insert into public.organizations(type, name, slug, website_url, is_test)
    values ('agency', btrim(p_name), left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-'), 40) || '-' || public.random_token(6),
            public.normalize_url(p_website_url), public.current_user_is_test())
    returning id into v_id;
    insert into public.memberships(user_id, org_id, role) values (v_uid, v_id, 'owner');
    insert into public.audit_events(actor_user_id, org_id, action, target) values (v_uid, v_id, 'org.created', 'agency');
  end if;
  insert into public.partner_tracks(org_id, track, note) values (v_id, 'agency', left(p_note, 500)) on conflict do nothing;
  insert into public.audit_events(actor_user_id, org_id, action) values (v_uid, v_id, 'agency.applied');
  return v_id;
end $$;

-- הסוכנות מזמינה משפיען לפי הקוד האישי שלו. הייצוג מתחיל רק כשהמשפיען מאשר.
create function public.agency_invite(p_agency uuid, p_creator_code text, p_split_bps int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_creator uuid; v_id uuid;
begin
  perform public.require_member(p_agency);
  if not exists (select 1 from public.partner_tracks where org_id = p_agency and track = 'agency' and status = 'active') then
    raise exception 'agency_not_active' using errcode = '42501';
  end if;
  if p_split_bps is null or p_split_bps < 0 or p_split_bps > 5000 then raise exception 'invalid_split' using errcode = '22023'; end if;
  begin v_creator := public.resolve_referral_code(btrim(p_creator_code)); exception when others then v_creator := null; end;
  if v_creator is null or (select type from public.organizations where id = v_creator) <> 'creator' then
    raise exception 'creator_not_found' using errcode = '22023';
  end if;
  if not public.same_test_side(p_agency, v_creator) or public.orgs_share_member(p_agency, v_creator) then
    raise exception 'creator_not_found' using errcode = '22023';
  end if;
  insert into public.agency_creators(agency_org_id, creator_org_id, split_bps, invited_by)
  values (p_agency, v_creator, p_split_bps, auth.uid()) returning id into v_id;
  insert into public.notifications(org_id, kind, payload)
  values (v_creator, 'agency_invite', jsonb_build_object('agency', (select name from public.organizations where id = p_agency), 'split_bps', p_split_bps));
  insert into public.audit_events(actor_user_id, org_id, action, target, details)
  values (auth.uid(), p_agency, 'agency.invited', v_creator::text, jsonb_build_object('split_bps', p_split_bps));
  return v_id;
exception when unique_violation then
  raise exception 'already_invited' using errcode = '23505';
end $$;

-- המשפיען מאשר או דוחה. מעל הסף: חובה לאשר במפורש שקרא את האזהרה (אישור נוסף).
create function public.creator_agency_respond(p_creator uuid, p_link uuid, p_accept boolean, p_high_split_ack boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.agency_creators;
begin
  perform public.require_member(p_creator);
  select * into k from public.agency_creators where id = p_link and creator_org_id = p_creator and status = 'invited' for update;
  if k.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if not p_accept then
    update public.agency_creators set status = 'declined', ended_at = now(), ended_by_side = 'creator' where id = k.id;
    insert into public.audit_events(actor_user_id, org_id, action, target) values (auth.uid(), p_creator, 'agency.declined', k.agency_org_id::text);
    return;
  end if;
  if k.split_bps > public.setting_int('agency_high_split_bps') and not coalesce(p_high_split_ack, false) then
    raise exception 'high_split_ack_required' using errcode = '22023';
  end if;
  if exists (select 1 from public.agency_creators where creator_org_id = p_creator and status = 'active') then
    raise exception 'already_represented' using errcode = '23505';
  end if;
  update public.agency_creators set status = 'active', accepted_at = now(), accepted_by = auth.uid(),
         high_split_ack = coalesce(p_high_split_ack, false) where id = k.id;
  insert into public.notifications(org_id, kind, payload)
  values (k.agency_org_id, 'agency_accepted', jsonb_build_object('creator', (select name from public.organizations where id = p_creator)));
  insert into public.audit_events(actor_user_id, org_id, action, target, details)
  values (auth.uid(), p_creator, 'agency.accepted', k.agency_org_id::text, jsonb_build_object('split_bps', k.split_bps, 'high_split_ack', p_high_split_ack));
end $$;

-- סיום ייצוג, מכל צד, בכל רגע. הגישה נסגרת מיד; התחייבויות קיימות נסגרות עד תאריך הסיום.
create function public.agency_end(p_org uuid, p_link uuid, p_reason text default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare k public.agency_creators; v_side text; v_until timestamptz;
begin
  perform public.require_member(p_org);
  select * into k from public.agency_creators where id = p_link and p_org in (agency_org_id, creator_org_id) and status in ('invited', 'active') for update;
  if k.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  v_side := case when p_org = k.creator_org_id then 'creator' else 'agency' end;
  if k.status = 'invited' then
    update public.agency_creators set status = case when v_side = 'creator' then 'declined' else 'cancelled' end,
           ended_at = now(), ended_by_side = v_side, end_reason = left(p_reason, 500) where id = k.id;
    return null;
  end if;
  v_until := now() + make_interval(days => coalesce(public.setting_int('agency_wind_down_days'), 30));
  update public.agency_creators set status = 'ended', ended_at = now(), ended_by_side = v_side, end_reason = left(p_reason, 500),
         wind_down_until = v_until where id = k.id;
  insert into public.notifications(org_id, kind, payload)
  values (case when v_side = 'creator' then k.agency_org_id else k.creator_org_id end, 'agency_ended', jsonb_build_object('until', v_until));
  insert into public.audit_events(actor_user_id, org_id, action, target, details)
  values (auth.uid(), p_org, 'agency.ended', p_link::text, jsonb_build_object('side', v_side, 'wind_down_until', v_until));
  return v_until;
end $$;

-- לוח הסוכנות: המשפיענים, מצב הייצוג והדוח. בלי פרטי לקוחות או הזמנות.
create function public.agency_dashboard(p_agency uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_member(p_agency);
  return json_build_object(
    'org', (select json_build_object('id', id, 'name', name) from public.organizations where id = p_agency),
    'track', (select json_build_object('status', status) from public.partner_tracks where org_id = p_agency and track = 'agency'),
    'high_split_bps', public.setting_int('agency_high_split_bps'),
    'wind_down_days', public.setting_int('agency_wind_down_days'),
    'creators', coalesce((select json_agg(json_build_object('id', k.id, 'name', o.name, 'status', k.status, 'split_bps', k.split_bps,
                   'invited_at', k.invited_at, 'accepted_at', k.accepted_at, 'ended_at', k.ended_at, 'wind_down_until', k.wind_down_until,
                   'statement', public.agency_link_statement(k.id)) order by k.invited_at desc)
                 from public.agency_creators k join public.organizations o on o.id = k.creator_org_id
                where k.agency_org_id = p_agency and k.status in ('invited', 'active', 'ended')), '[]'));
end $$;

-- המשפיען רואה את ההזמנות והייצוג שלו, באותו דוח שקוף.
create function public.creator_agency_links(p_creator uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_member(p_creator);
  return json_build_object(
    'high_split_bps', public.setting_int('agency_high_split_bps'),
    'wind_down_days', public.setting_int('agency_wind_down_days'),
    'links', coalesce((select json_agg(json_build_object('id', k.id, 'agency', o.name, 'status', k.status, 'split_bps', k.split_bps,
                 'invited_at', k.invited_at, 'accepted_at', k.accepted_at, 'ended_at', k.ended_at, 'wind_down_until', k.wind_down_until,
                 'statement', public.agency_link_statement(k.id)) order by k.invited_at desc)
               from public.agency_creators k join public.organizations o on o.id = k.agency_org_id
              where k.creator_org_id = p_creator and k.status in ('invited', 'active', 'ended')), '[]'));
end $$;

-- מבט הנהלה: גם סוכנויות מופיעות ברשימת השותפים לאישור
create or replace function public.admin_partners_overview() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select json_agg(x order by x.revenue desc) from (
    select o.id, o.name, o.type,
           (select json_agg(json_build_object('track', track, 'status', status)) from public.partner_tracks t where t.org_id = o.id) as tracks,
           case when o.type = 'agency' then (select count(*) from public.agency_creators k where k.agency_org_id = o.id and k.status = 'active')
                else (select count(*) from public.referrals r where r.referrer_org_id = o.id and r.program = 'partner') end as stores,
           coalesce((select sum(ii.amount_minor) from public.invoice_items ii join public.invoices i on i.id = ii.invoice_id and i.status = 'paid'
                       join public.commission_ledger l on l.id = ii.ledger_id
                       join public.referrals r on r.referred_org_id = l.store_org_id and r.referrer_org_id = o.id and r.program = 'partner'), 0) as revenue,
           coalesce((select sum(amount_minor) from public.referral_rewards where referrer_org_id = o.id), 0) as rewards,
           (select count(*) from public.partner_disputes d where d.claimed_partner_org = o.id and d.status = 'open') as open_disputes
      from public.organizations o where o.type in ('partner', 'agency')) x), '[]');
end $$;

revoke all on function public.agency_link_statement(uuid) from public, anon, authenticated;
grant execute on function public.agency_apply(text, text, text), public.agency_invite(uuid, text, int),
  public.creator_agency_respond(uuid, uuid, boolean, boolean), public.agency_end(uuid, uuid, text),
  public.agency_dashboard(uuid), public.creator_agency_links(uuid), public.agency_can_manage(uuid, uuid) to authenticated;
