-- הצטרפות לקמפיין של חנות שמאשרת שותפים ידנית (או שאין לה הצעה קבועה פעילה):
-- במקום שגיאה "בקשו להצטרף להצעה הקבועה קודם", נשלחת לחנות בקשה, והיא מחליטה. הקמפיין עדיין לא עוקף אישור ידני.
-- באישור בקשה לקמפיין, תנאי הבסיס של השותפות הם תנאי ההצעה הקבועה החיה של החנות (אם יש), ולא תעריף הקמפיין:
-- תעריף הקמפיין חל רק בזמן הקמפיין. אם אין הצעה קבועה, תנאי הבסיס הם אלה שהחנות אישרה בבקשה.
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.join_opportunity(uuid,uuid,text)'::regprocedure) into d;
  n := replace(d, $x$        if v_std.id is null or v_std.status <> 'live' or not v_std.auto_approve then
          raise exception 'join_standing_first' using errcode = '22023';
        end if;$x$, $x$        if v_std.id is null or v_std.status <> 'live' or not v_std.auto_approve then
          insert into public.opportunity_applications(opportunity_id, creator_org_id, status, message)
          values (o.id, p_creator, 'pending', nullif(btrim(coalesce(p_message, '')), '')) returning id into v_app;
          insert into public.notifications(org_id, kind, payload)
          values (o.store_org_id, 'application_received', jsonb_build_object('application_id', v_app,
                  'creator', (select name from public.organizations where id = p_creator), 'opportunity', o.title));
          insert into public.funnel_events(event, org_id) values ('opportunity_joined', p_creator);
          return json_build_object('application_id', v_app, 'status', 'pending');
        end if;$x$);
  if n = d then raise exception 'join_opportunity: expected text not found'; end if;
  execute n;

  select pg_get_functiondef('public.decide_application(uuid,boolean)'::regprocedure) into d;
  n := replace(d, $x$declare a public.opportunity_applications; o public.opportunities; v_res json;$x$,
                  $x$declare a public.opportunity_applications; o public.opportunities; v_res json; b public.opportunities;$x$);
  n := replace(n, $x$    v_res := public.upsert_agreement_terms(o.store_org_id, a.creator_org_id, o.commission_bps, o.coupon_discount_pct, o.attribution_days);$x$,
                  $x$    b := o;
    if o.kind = 'campaign' then
      select * into b from public.opportunities where store_org_id = o.store_org_id and kind = 'standing' and status = 'live';
      if b.id is null then b := o; end if;
    end if;
    v_res := public.upsert_agreement_terms(o.store_org_id, a.creator_org_id, b.commission_bps, b.coupon_discount_pct, b.attribution_days);$x$);
  if n = d or position('b := o;' in n) = 0 then raise exception 'decide_application: expected text not found'; end if;
  execute n;
end $do$;
