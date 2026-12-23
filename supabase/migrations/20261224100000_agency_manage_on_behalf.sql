-- סוכנויות: ניהול בשם משפיען מיוצג, רק כל עוד הייצוג פעיל והסוכנות פעילה (agency_can_manage).
-- הסוכנות רואה את מצב המשפיען (שותפויות, קודים, בקשות פתוחות, עמלות מצטברות, בלי פרטי לקוחות או הזמנות),
-- ויכולה להצטרף בשמו להצעות ולקמפיינים מהקטלוג. כל פעולה בשם המשפיען נרשמת ביומן, והמשפיען מקבל הודעה.
-- הסוכנות לא יכולה לשנות פרטי תשלום, לסיים שותפויות או לשנות תנאים בשם המשפיען.

-- הקשר פנימי בתוך טרנזקציה: "סוכנות X פועלת עכשיו בשם משפיען Y". גם אם מישהו יקבע את ההגדרה בעצמו,
-- הבדיקה מאמתת מחדש שהמשתמש חבר בסוכנות ושהייצוג פעיל, כך שזיוף ההגדרה לא נותן שום הרשאה נוספת.
create function public.agency_acting_for(p_creator uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v text := nullif(current_setting('duosell.agency_acting', true), ''); v_agency uuid; v_creator uuid;
begin
  if v is null or auth.uid() is null then return false; end if;
  begin
    v_agency := split_part(v, ':', 1)::uuid; v_creator := split_part(v, ':', 2)::uuid;
  exception when others then return false; end;
  return v_creator = p_creator
     and exists (select 1 from public.memberships where org_id = v_agency and user_id = auth.uid())
     and public.agency_can_manage(v_agency, p_creator);
end $$;
revoke all on function public.agency_acting_for(uuid) from public, anon, authenticated;

-- הצטרפות להצעה: מותרת גם לסוכנות שפועלת בשם המשפיען (רק דרך agency_join_opportunity)
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.join_opportunity(uuid,uuid,text)'::regprocedure) into d;
  n := replace(d, 'if not public.is_admin(p_creator) then',
                  'if not (public.is_admin(p_creator) or public.agency_acting_for(p_creator)) then');
  if n = d then raise exception 'join_opportunity: expected text not found'; end if;
  execute n;
end $do$;

-- הקישור בין הסוכנות למשפיען, רק אם הסוכנות יכולה לנהל אותו עכשיו
create function public.agency_managed_creator(p_agency uuid, p_link uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_creator uuid;
begin
  perform public.require_member(p_agency);
  select creator_org_id into v_creator from public.agency_creators where id = p_link and agency_org_id = p_agency and status = 'active';
  if v_creator is null or not public.agency_can_manage(p_agency, v_creator) then
    raise exception 'not_managed' using errcode = '42501';
  end if;
  return v_creator;
end $$;
revoke all on function public.agency_managed_creator(uuid, uuid) from public, anon, authenticated;

-- מבט הסוכנות על משפיען מיוצג. בלי פרטי לקוחות, בלי מספרי הזמנות ובלי פרטי תשלום של המשפיען.
create function public.agency_creator_view(p_agency uuid, p_link uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_creator uuid := public.agency_managed_creator(p_agency, p_link);
begin
  return json_build_object(
    'link', p_link,
    'creator', (select json_build_object('id', id, 'name', name, 'referral_code', referral_code) from public.organizations where id = v_creator),
    'split_bps', (select split_bps from public.agency_creators where id = p_link),
    'pending_minor', (select coalesce(sum(amount_minor), 0) from public.commission_ledger where party_org_id = v_creator and party_role = 'creator' and state = 'pending' and currency = 'ILS'),
    'approved_minor', (select coalesce(sum(amount_minor), 0) from public.commission_ledger where party_org_id = v_creator and party_role = 'creator' and state = 'approved' and currency = 'ILS'),
    'partnerships', coalesce((select json_agg(x order by x.created_at desc) from (
        select a.created_at, s.id as store_org_id, s.name as store_name, s.website_url, pc.code, v.commission_bps, v.coupon_discount_pct,
               (select count(*) from public.attributions t where t.agreement_version_id in
                  (select id from public.agreement_versions where agreement_id = a.id)) as sales
          from public.agreements a join public.organizations s on s.id = a.store_org_id
          join lateral (select commission_bps, coupon_discount_pct from public.agreement_versions
                        where agreement_id = a.id order by version desc limit 1) v on true
          left join public.partner_codes pc on pc.agreement_id = a.id and pc.active
         where a.creator_org_id = v_creator and a.status = 'active') x), '[]'),
    'applications', coalesce((select json_agg(x order by x.created_at desc) from (
        select ap.opportunity_id, ap.status, ap.created_at, o.title, s.name as store_name
          from public.opportunity_applications ap join public.opportunities o on o.id = ap.opportunity_id
          join public.organizations s on s.id = o.store_org_id
         where ap.creator_org_id = v_creator order by ap.created_at desc limit 30) x), '[]'));
end $$;

-- הצטרפות להצעה בשם המשפיען. אותם כללים בדיוק כמו כשהמשפיען מצטרף בעצמו (אישור אוטומטי או בקשה לחנות).
create function public.agency_join_opportunity(p_agency uuid, p_link uuid, p_opportunity uuid, p_message text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare v_creator uuid := public.agency_managed_creator(p_agency, p_link); v_res json;
begin
  if (select count(*) from public.audit_events where org_id = p_agency and action = 'agency.joined_for_creator'
        and created_at > now() - interval '1 day') >= 50 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  perform set_config('duosell.agency_acting', p_agency::text || ':' || v_creator::text, true);
  begin
    v_res := public.join_opportunity(p_opportunity, v_creator, p_message);
  exception when others then
    perform set_config('duosell.agency_acting', '', true);
    raise;
  end;
  perform set_config('duosell.agency_acting', '', true);
  insert into public.notifications(org_id, kind, payload)
  values (v_creator, 'agency_joined_for_you', jsonb_build_object(
            'agency', (select name from public.organizations where id = p_agency),
            'opportunity', (select title from public.opportunities where id = p_opportunity),
            'store', (select s.name from public.opportunities o join public.organizations s on s.id = o.store_org_id where o.id = p_opportunity),
            'status', v_res ->> 'status'));
  insert into public.audit_events(actor_user_id, org_id, action, target, details)
  values (auth.uid(), p_agency, 'agency.joined_for_creator', v_creator::text,
          jsonb_build_object('opportunity', p_opportunity, 'status', v_res ->> 'status'));
  return v_res;
end $$;

grant execute on function public.agency_creator_view(uuid, uuid), public.agency_join_opportunity(uuid, uuid, uuid, text) to authenticated;
