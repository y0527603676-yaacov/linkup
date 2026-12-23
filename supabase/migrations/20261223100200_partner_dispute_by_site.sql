-- שותף פותח בירור שיוך מתוך הלוח שלו לפי כתובת האתר של החנות (הוא לא מכיר מזהים פנימיים).
-- ההכרעה נשארת אצל הנהלת Duosell, תוך 14 ימי עסקים. אין חשיפה של פרטי החנות או של המפנה הנוכחי לשותף.
create function public.partner_dispute_open_by_site(p_org uuid, p_site text, p_reason text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_host text;
begin
  perform public.require_member(p_org);
  if (select type from public.organizations where id = p_org) <> 'partner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'invalid_input' using errcode = '22023'; end if;
  v_host := lower(regexp_replace(regexp_replace(btrim(coalesce(p_site, '')), '^https?://(www\.)?', ''), '/.*$', ''));
  if v_host = '' then raise exception 'invalid_input' using errcode = '22023'; end if;
  if (select count(*) from public.partner_disputes where opened_by_org = p_org and opened_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many' using errcode = '54000';
  end if;
  select c.org_id into v_store from public.store_connections c
   where lower(regexp_replace(regexp_replace(c.site_url, '^https?://(www\.)?', ''), '/.*$', '')) = v_host
   order by c.created_at limit 1;
  -- גם כשהחנות לא נמצאה הבקשה נרשמת להנהלה (בלי לגלות לשותף אם החנות קיימת)
  if v_store is null then
    insert into public.audit_events(actor_user_id, org_id, action, target, details)
    values (auth.uid(), p_org, 'partner.dispute_unmatched', v_host, jsonb_build_object('reason', left(p_reason, 2000)));
    return json_build_object('ok', true);
  end if;
  perform public.partner_dispute_open(p_org, v_store, left(btrim(p_reason), 2000));
  return json_build_object('ok', true);
end $$;
grant execute on function public.partner_dispute_open_by_site(uuid, text, text) to authenticated;
