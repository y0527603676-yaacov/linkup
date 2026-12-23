-- תקרת תגמול משולבת (אושרה 24 בדצמבר 2026): כל המפנים יחד (השותפים המייסדים ושותף Duosell Partners של החנות)
-- מקבלים לכל היותר 50% מעמלת Duosell על אותה מכירה.
-- סדר עדיפות: השותפים המייסדים שומרים על החלק שלהם (התחייבות קודמת, עד 40%), ושותף Duosell Partners מקבל
-- את האחוז שלו עד מה שנשאר מתחת לתקרה. כך החישוב יציב גם כשתגמול השותף נדחה עד סגירת החודש.
insert into public.app_settings(key, value) values ('partner_combined_cap_bps', '5000') on conflict (key) do nothing;

create or replace function public.referral_shares(p_attribution uuid)
returns table (referral_id uuid, referrer_org_id uuid, share_bps int)
language plpgsql volatile security definer set search_path = '' as $$
declare a public.attributions; v_sale timestamptz; v_days int := public.setting_int('referral_reward_days'); p record; v_bps int;
        v_cap int := coalesce(public.setting_int('partner_combined_cap_bps'), 5000); v_used int := 0;
begin
  select * into a from public.attributions where id = p_attribution;
  if not found or a.self_referral_suspected then return; end if;
  select order_created_at into v_sale from public.orders where id = a.order_id;
  for p in
    with cand as (
      select r.id, r.referrer_org_id, r.reward_bps, public.first_sale_at(r.referred_org_id, r.created_at) as fs, r.reward_until
        from public.referrals r
       where r.referred_org_id in (a.store_org_id, a.creator_org_id)
         and r.program = 'founding_partners' and r.status = 'active' and r.reward_bps > 0
    ), elig as (
      select c.* from cand c
       where c.fs is not null and c.fs <= c.reward_until
         and v_sale >= c.fs and v_sale < c.fs + make_interval(days => v_days)
         and not public.orgs_share_member(c.referrer_org_id, a.store_org_id)
         and not public.orgs_share_member(c.referrer_org_id, a.creator_org_id)
    ), per_ref as (
      select distinct on (e.referrer_org_id) e.id, e.referrer_org_id, e.reward_bps from elig e order by e.referrer_org_id, e.fs
    )
    select x.id, x.referrer_org_id, (x.reward_bps / (select count(*) from per_ref))::int as bps from per_ref x
  loop
    v_bps := least(p.bps, greatest(v_cap - v_used, 0));
    continue when v_bps <= 0;
    referral_id := p.id; referrer_org_id := p.referrer_org_id; share_bps := v_bps;
    v_used := v_used + v_bps;
    return next;
  end loop;

  for p in select r.id, r.referrer_org_id from public.referrals r
            where r.referred_org_id = a.store_org_id and r.program = 'partner' and r.status = 'active' loop
    v_bps := public.partner_share_bps(p.id, p_attribution);
    if v_bps is not null and v_bps > 0 then
      v_bps := least(v_bps, greatest(v_cap - v_used, 0));
      continue when v_bps <= 0;
      referral_id := p.id; referrer_org_id := p.referrer_org_id; share_bps := v_bps;
      v_used := v_used + v_bps;
      return next;
    end if;
  end loop;
end $$;
