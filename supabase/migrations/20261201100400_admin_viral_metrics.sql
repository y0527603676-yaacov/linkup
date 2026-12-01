-- Viral metrics for the admin overview (read-only):
--  - spread factor: new activities in the window that were brought by an existing one (referrals: invite or partner page),
--    divided by the activities that existed when the window started. Above 1 the network grows by itself.
--  - share of new activities that came through a referral.
--  - cycle time: median days from the inviter joining to the invitee joining (all referrals).
-- Real activities only unless p_include_test; a referral counts only when both sides are in scope.
create or replace function public.admin_viral_metrics(p_days int default 30, p_include_test boolean default false)
returns json language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with o as (select id, created_at from public.organizations where p_include_test or not is_test),
    r as (select rf.created_at, ro.created_at as referrer_joined, rd.created_at as referred_joined, rf.referrer_org_id
            from public.referrals rf
            join o ro on ro.id = rf.referrer_org_id
            join o rd on rd.id = rf.referred_org_id)
    select json_build_object(
      'days', greatest(1, least(coalesce(p_days, 30), 365)),
      'base', (select count(*) from o where created_at < v_from),
      'new', (select count(*) from o where created_at >= v_from),
      'referred_new', (select count(*) from r where referred_joined >= v_from),
      'inviters', (select count(distinct referrer_org_id) from r where referred_joined >= v_from),
      'referrals_total', (select count(*) from r),
      'cycle_median_days', (select round((percentile_cont(0.5) within group (order by extract(epoch from (referred_joined - referrer_joined)) / 86400))::numeric, 1)
                              from r where referred_joined >= referrer_joined)));
end $$;
revoke all on function public.admin_viral_metrics(int, boolean) from public, anon;
grant execute on function public.admin_viral_metrics(int, boolean) to authenticated;
