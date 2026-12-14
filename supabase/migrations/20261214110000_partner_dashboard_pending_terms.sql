-- לוח השותף: שותף טכנולוגי שבקשתו בבדיקה רואה כבר את תנאי המסלול שביקש (מדרגות 20%–40%), ולא את תנאי ההפניות.
do $do$
declare d text;
begin
  select pg_get_functiondef('public.partner_dashboard(uuid)'::regprocedure) into d;
  d := replace(d, $x$track = 'technology' and status in ('active', 'frozen'))$x$, $x$track = 'technology' and status in ('pending', 'active', 'frozen'))$x$);
  execute d;
end $do$;
