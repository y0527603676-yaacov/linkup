-- Duosell Partners — שלב 1: תשתית שותפי הפניות ושותפים טכנולוגיים (סוכנויות בשלב הבא).
-- מרחיב את מנגנון ההפניות הקיים (referrals / referral_rewards / wallet) ולא בונה מנגנון שני.
-- סגור לציבור: partners_open = false. רק הנהלת Duosell מאשרת שותפים.
-- כסף: יחידות מינימום (bigint). שיעורים: נקודות בסיס (bps).

insert into public.app_settings(key, value) values
  ('partners_open', 'false'),              -- דף ההצטרפות הציבורי פתוח
  ('partner_snapshot_lag_days', '45')      -- ימים אחרי סוף החודש עד שתמונת המדרגות סופית (חלון החזרות)
on conflict (key) do nothing;

/* ================= סוג פעילות: שותף ================= */
alter table public.organizations drop constraint if exists organizations_type_check;
alter table public.organizations add constraint organizations_type_check check (type in ('store', 'creator', 'agency', 'partner'));

/* ================= תנאים בגרסאות ================= */
-- tiers: [{"from":1,"bps":2000},{"from":10,"bps":2500},...] בסדר עולה. partner_org_id null = ברירת מחדל.
create table public.partner_terms (
  id uuid primary key default gen_random_uuid(),
  track text not null check (track in ('referral', 'technology')),
  partner_org_id uuid references public.organizations(id),
  tiers jsonb not null,
  full_months int not null check (full_months between 1 and 120),
  tail_months int not null default 0 check (tail_months between 0 and 60),
  tail_bps int not null default 0 check (tail_bps between 0 and 5000),
  active_days int not null default 90 check (active_days between 7 and 365),
  link_days int not null default 30 check (link_days between 1 and 365),
  connect_days int not null default 90 check (connect_days between 1 and 365),
  effective_from timestamptz not null default now(),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index partner_terms_lookup on public.partner_terms(track, partner_org_id, effective_from desc);
create trigger partner_terms_append_only before update or delete on public.partner_terms
  for each row execute function public.forbid_change();
alter table public.partner_terms enable row level security;

create function public.partner_tiers_valid(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare e jsonb; prev int := 0; i int := 0;
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 or jsonb_array_length(p) > 10 then return false; end if;
  for e in select * from jsonb_array_elements(p) loop
    i := i + 1;
    if (e ->> 'from') is null or (e ->> 'bps') is null then return false; end if;
    if (e ->> 'from')::int <= prev or (i = 1 and (e ->> 'from')::int <> 1) then return false; end if;
    if (e ->> 'bps')::int < 0 or (e ->> 'bps')::int > 5000 then return false; end if;
    prev := (e ->> 'from')::int;
  end loop;
  return true;
end $$;
alter table public.partner_terms add constraint partner_terms_tiers_ok check (public.partner_tiers_valid(tiers));

-- ברירות המחדל שאושרו (14.12.2026)
insert into public.partner_terms(track, tiers, full_months, tail_months, tail_bps, active_days, link_days, connect_days, effective_from) values
  ('referral', '[{"from":1,"bps":1000}]', 12, 0, 0, 90, 30, 90, '2026-01-01'),
  ('technology', '[{"from":1,"bps":2000},{"from":10,"bps":2500},{"from":25,"bps":3000},{"from":50,"bps":3500},{"from":100,"bps":4000}]',
   24, 12, 1000, 90, 30, 90, '2026-01-01');

-- התנאים שבתוקף לשותף ולמסלול ברגע נתון (פרטניים לפני ברירת מחדל)
create function public.partner_terms_at(p_partner uuid, p_track text, p_at timestamptz) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.partner_terms
   where track = p_track and (partner_org_id = p_partner or partner_org_id is null) and effective_from <= p_at
   order by (partner_org_id is null), effective_from desc limit 1;
$$;

/* ================= מסלולים ומצב השותף ================= */
create table public.partner_tracks (
  org_id uuid not null references public.organizations(id),
  track text not null check (track in ('referral', 'technology')),
  status text not null default 'pending' check (status in ('pending', 'active', 'frozen', 'ended', 'rejected')),
  note text check (char_length(note) <= 500),
  applied_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  ended_at timestamptz,
  ended_for_breach boolean not null default false,
  primary key (org_id, track)
);
alter table public.partner_tracks enable row level security;
create policy partner_tracks_read on public.partner_tracks for select to authenticated
  using (exists (select 1 from public.memberships m where m.org_id = partner_tracks.org_id and m.user_id = auth.uid()));

/* ================= הרשאת שירות (נפרדת מהשיוך המסחרי) ================= */
create table public.store_service_grants (
  id uuid primary key default gen_random_uuid(),
  store_org_id uuid not null references public.organizations(id),
  partner_org_id uuid not null references public.organizations(id),
  source text not null check (source in ('signup_link', 'store')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid
);
create unique index store_service_grants_open on public.store_service_grants(store_org_id, partner_org_id) where revoked_at is null;
alter table public.store_service_grants enable row level security;

create function public.service_grant_active(p_store uuid, p_partner uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.store_service_grants g where g.store_org_id = p_store and g.partner_org_id = p_partner
                    and g.granted_at <= p_at and (g.revoked_at is null or g.revoked_at > p_at));
$$;

/* ================= הפניות: תוכנית partner ================= */
alter table public.referrals drop constraint if exists referrals_program_check;
alter table public.referrals add constraint referrals_program_check check (program in ('founding_partners', 'legacy', 'none', 'partner'));
alter table public.referrals add column if not exists partner_track text check (partner_track in ('referral', 'technology'));
alter table public.referrals add column if not exists terms_id uuid references public.partner_terms(id);

-- חנות שנרשמה בקישור של שותף מאושר נכנסת לתוכנית partner (מפנה אחד בלבד, כמו היום). משפיענים ושאר
-- ההפניות ממשיכים בכלל הקיים של השותפים המייסדים.
create or replace function public.referrals_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_track text;
begin
  select t.track into v_track from public.partner_tracks t
    join public.organizations ro on ro.id = new.referrer_org_id and ro.type = 'partner'
    join public.organizations so on so.id = new.referred_org_id and so.type = 'store'
   where t.org_id = new.referrer_org_id and t.status = 'active'
   order by (t.track = 'technology') desc limit 1;
  if v_track is not null then
    new.program := 'partner';
    new.partner_track := v_track;
    new.terms_id := public.partner_terms_at(new.referrer_org_id, v_track, now());
    new.reward_bps := 0;
  elsif public.setting_bool('founding_partners_open') then
    new.program := 'founding_partners';
    new.reward_bps := public.setting_int('referral_reward_bps');
  else
    new.program := 'none';
    new.reward_bps := 0;
  end if;
  new.reward_until := coalesce(new.reward_until, now() + make_interval(months => public.setting_int('referral_months')));
  if public.orgs_share_member(new.referrer_org_id, new.referred_org_id) then
    new.status := 'blocked';
  end if;
  return new;
end $$;

-- שותף טכנולוגי מקבל אוטומטית הרשאת צפייה במצב החיבור של חנות שהביא. החנות רואה ויכולה לבטל.
create function public.referrals_partner_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.program = 'partner' and new.partner_track = 'technology' and new.status = 'active' then
    insert into public.store_service_grants(store_org_id, partner_org_id, source)
    values (new.referred_org_id, new.referrer_org_id, 'signup_link') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger referrals_partner_grant after insert on public.referrals
  for each row execute function public.referrals_partner_grant();

/* ================= חישוב ================= */
create function public.store_first_paid_at(p_store uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select min(paid_at) from public.invoices where store_org_id = p_store and status = 'paid' and total_minor + credit_minor > 0;
$$;

-- מספר החודש בתקופת הזכאות (1 = החודש של התשלום הראשון של החנות ל-Duosell)
create function public.partner_month_index(p_store uuid, p_month date) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(1, coalesce((extract(year from p_month)::int - extract(year from f)::int) * 12
                              + extract(month from p_month)::int - extract(month from f)::int + 1, 1))
    from (select date_trunc('month', public.store_first_paid_at(p_store)) as f) x;
$$;

-- מכירה מזכה: לא חשד להפניה עצמית, לא בוטלה במלואה, העמלה ל-Duosell אושרה (חלון ההחזרות עבר),
-- והמשפיען לא חולק אדם עם השותף.
create function public.partner_store_active(p_store uuid, p_partner uuid, p_month date, p_days int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attributions a join public.orders o on o.id = a.order_id
     where a.store_org_id = p_store and not a.self_referral_suspected
       and o.order_created_at >= p_month::timestamptz - make_interval(days => p_days)
       and o.order_created_at < (p_month + interval '1 month')
       and public.effective_base_minor(o.status, o.total_minor, o.base_minor, o.refunded_minor) > 0
       and not public.orgs_share_member(p_partner, a.creator_org_id)
       and exists (select 1 from public.commission_ledger l where l.attribution_id = a.id and l.party_role = 'platform'
                     and l.state = 'approved' and l.amount_minor > 0));
$$;

create table public.partner_month_snapshots (
  partner_org_id uuid not null references public.organizations(id),
  month date not null,
  store_org_id uuid not null references public.organizations(id),
  rank int not null,
  rate_bps int not null,
  created_at timestamptz not null default now(),
  primary key (partner_org_id, month, store_org_id)
);
create table public.partner_month_closed (
  partner_org_id uuid not null references public.organizations(id),
  month date not null,
  active_stores int not null,
  closed_at timestamptz not null default now(),
  primary key (partner_org_id, month)
);
create trigger partner_month_snapshots_append_only before update or delete on public.partner_month_snapshots
  for each row execute function public.forbid_change();
create trigger partner_month_closed_append_only before update or delete on public.partner_month_closed
  for each row execute function public.forbid_change();
alter table public.partner_month_snapshots enable row level security;
alter table public.partner_month_closed enable row level security;

create function public.tier_bps(p_tiers jsonb, p_rank int) returns int
language sql immutable set search_path = '' as $$
  select (e ->> 'bps')::int from jsonb_array_elements(p_tiers) e
   where (e ->> 'from')::int <= p_rank order by (e ->> 'from')::int desc limit 1;
$$;

-- סוגר חודש לשותף טכנולוגי: קובע לכל חנות פעילה בתקופת התגמול המלא את מקומה ואת האחוז השולי שלה.
-- רץ רק אחרי שחלון ההחזרות של החודש עבר, ופעם אחת בלבד. חנות שהפכה לפעילה באמצע החודש נספרת.
create function public.partner_close_month(p_partner uuid, p_month date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_lag int := public.setting_int('partner_snapshot_lag_days'); n int;
begin
  if p_month <> date_trunc('month', p_month)::date then raise exception 'invalid_month' using errcode = '22023'; end if;
  if exists (select 1 from public.partner_month_closed where partner_org_id = p_partner and month = p_month) then return true; end if;
  if (p_month + interval '1 month' + make_interval(days => v_lag)) > now() then return false; end if;
  perform pg_advisory_xact_lock(hashtext('partner_close:' || p_partner::text || ':' || p_month::text));
  if exists (select 1 from public.partner_month_closed where partner_org_id = p_partner and month = p_month) then return true; end if;
  insert into public.partner_month_snapshots(partner_org_id, month, store_org_id, rank, rate_bps)
  select p_partner, p_month, x.store, x.rk, coalesce(public.tier_bps(x.tiers, x.rk::int), 0)
    from (select r.referred_org_id as store, t.tiers,
                 row_number() over (order by public.first_sale_at(r.referred_org_id, r.created_at), r.referred_org_id) as rk
            from public.referrals r join public.partner_terms t on t.id = r.terms_id
           where r.referrer_org_id = p_partner and r.program = 'partner' and r.partner_track = 'technology' and r.status = 'active'
             and public.service_grant_active(r.referred_org_id, p_partner, (p_month + interval '1 month' - interval '1 second'))
             and public.partner_month_index(r.referred_org_id, p_month) <= t.full_months
             and public.partner_store_active(r.referred_org_id, p_partner, p_month, t.active_days)) x;
  get diagnostics n = row_count;
  insert into public.partner_month_closed(partner_org_id, month, active_stores) values (p_partner, p_month, n);
  return true;
end $$;

-- אחוז התגמול של שותף על מכירה מסוימת. null = עוד לא סופי (החודש לא נסגר) ולכן נדחה לריצה הבאה.
-- השיעור נקבע לפי חודש המכירה, לא לפי מועד הגבייה.
create function public.partner_share_bps(p_referral uuid, p_attribution uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.referrals; a public.attributions; t public.partner_terms; tr public.partner_tracks;
        v_sale timestamptz; v_month date; i int; v_rate int; rt public.partner_terms;
begin
  select * into r from public.referrals where id = p_referral;
  select * into a from public.attributions where id = p_attribution;
  if r.id is null or a.id is null or r.program <> 'partner' or r.status <> 'active' then return 0; end if;
  if a.self_referral_suspected or public.orgs_share_member(r.referrer_org_id, a.creator_org_id)
     or public.orgs_share_member(r.referrer_org_id, a.store_org_id) then return 0; end if;
  select * into tr from public.partner_tracks where org_id = r.referrer_org_id and track = r.partner_track;
  select order_created_at into v_sale from public.orders where id = a.order_id;
  if tr.status = 'ended' and tr.ended_for_breach and v_sale >= tr.ended_at then return 0; end if;
  select * into t from public.partner_terms where id = r.terms_id;
  -- החנות חייבת להתחבר טכנית בתוך חלון החיבור
  if not exists (select 1 from public.store_connections c where c.org_id = r.referred_org_id
                    and c.created_at <= r.created_at + make_interval(days => t.connect_days)) then return 0; end if;
  v_month := date_trunc('month', v_sale)::date;
  i := public.partner_month_index(r.referred_org_id, v_month);

  if r.partner_track = 'technology' and public.service_grant_active(r.referred_org_id, r.referrer_org_id, v_sale) then
    if i <= t.full_months then
      if not public.partner_close_month(r.referrer_org_id, v_month) then return null; end if;
      select rate_bps into v_rate from public.partner_month_snapshots
       where partner_org_id = r.referrer_org_id and month = v_month and store_org_id = r.referred_org_id;
      if v_rate is null then
        -- מכירה שאושרה אחרי סגירת החודש (למשל חנות שהחלה למכור בסוף החודש): החנות לא מפסידה.
        -- היא מצורפת לצילום החודש במקום הבא ברשימה, באחוז השולי של המקום הזה, ונרשמת לביקורת.
        perform pg_advisory_xact_lock(hashtext('partner_close:' || r.referrer_org_id::text || ':' || v_month::text));
        select rate_bps into v_rate from public.partner_month_snapshots
         where partner_org_id = r.referrer_org_id and month = v_month and store_org_id = r.referred_org_id;
        if v_rate is null then
          select coalesce(max(rank), 0) + 1 into i from public.partner_month_snapshots
           where partner_org_id = r.referrer_org_id and month = v_month;
          v_rate := coalesce(public.tier_bps(t.tiers, i), 0);
          insert into public.partner_month_snapshots(partner_org_id, month, store_org_id, rank, rate_bps)
          values (r.referrer_org_id, v_month, r.referred_org_id, i, v_rate);
        end if;
      end if;
      return v_rate;
    elsif i <= t.full_months + t.tail_months then
      return t.tail_bps;
    end if;
    return 0;
  end if;

  -- שותף הפניות, או שותף טכנולוגי שהחנות ביטלה לו את הרשאת השירות: תנאי ההפניות שבתוקף בעת השיוך
  select * into rt from public.partner_terms where id = coalesce(
    case when r.partner_track = 'referral' then r.terms_id end,
    public.partner_terms_at(r.referrer_org_id, 'referral', r.created_at));
  if i <= rt.full_months then return coalesce(public.tier_bps(rt.tiers, 1), 0); end if;
  return 0;
end $$;

-- מי מרוויח ממכירה: השותפים המייסדים כמו קודם (עד 40% מחולקים), ובנוסף שותף Duosell Partners של החנות.
-- שותף שהאחוז שלו עוד לא סופי לא מופיע עכשיו, ומתווסף בריצה היומית (מפתח הרישום מונע כפילות).
create or replace function public.referral_shares(p_attribution uuid)
returns table (referral_id uuid, referrer_org_id uuid, share_bps int)
language plpgsql volatile security definer set search_path = '' as $$
declare a public.attributions; v_sale timestamptz; v_days int := public.setting_int('referral_reward_days'); p record; v_bps int;
begin
  select * into a from public.attributions where id = p_attribution;
  if not found or a.self_referral_suspected then return; end if;
  select order_created_at into v_sale from public.orders where id = a.order_id;
  return query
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
  select x.id, x.referrer_org_id, (x.reward_bps / (select count(*) from per_ref))::int from per_ref x;

  for p in select r.id, r.referrer_org_id from public.referrals r
            where r.referred_org_id = a.store_org_id and r.program = 'partner' and r.status = 'active' loop
    v_bps := public.partner_share_bps(p.id, p_attribution);
    if v_bps is not null and v_bps > 0 then
      referral_id := p.id; referrer_org_id := p.referrer_org_id; share_bps := v_bps;
      return next;
    end if;
  end loop;
end $$;

-- קיזוז החזר לפי השיעור המקורי, לכל מפנה בנפרד (גם כשהתגמול של השותף נרשם מאוחר יותר).
create or replace function public.settle_reward_reversals() returns int
language plpgsql security definer set search_path = '' as $$
declare l record; r record; n int := 0; v_amt bigint; v_id uuid;
begin
  for l in select cl.* from public.commission_ledger cl
            where cl.party_role = 'platform' and cl.state = 'approved' and cl.amount_minor < 0
              and exists (select 1 from public.referral_rewards rr where rr.attribution_id = cl.attribution_id
                            and not exists (select 1 from public.referral_rewards x where x.ledger_id = cl.id
                                              and x.referrer_org_id = rr.referrer_org_id)) loop
    for r in select rr.referral_id, rr.referrer_org_id, max(rr.share_bps) as share_bps, sum(rr.amount_minor) as net, max(rr.currency) as currency
               from public.referral_rewards rr where rr.attribution_id = l.attribution_id
              group by rr.referral_id, rr.referrer_org_id loop
      continue when exists (select 1 from public.referral_rewards x where x.ledger_id = l.id and x.referrer_org_id = r.referrer_org_id);
      v_amt := greatest(floor(l.amount_minor::numeric * r.share_bps / 10000)::bigint, -r.net);
      continue when v_amt >= 0;
      v_id := null;
      insert into public.referral_rewards(referral_id, referrer_org_id, invoice_item_id, ledger_id, attribution_id, share_bps,
                                          amount_minor, currency, idempotency_key)
      values (r.referral_id, r.referrer_org_id, null, l.id, l.attribution_id, r.share_bps, v_amt, r.currency,
              'led:' || l.id::text || ':' || r.referrer_org_id::text)
      on conflict (idempotency_key) do nothing returning id into v_id;
      if v_id is not null then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- ריצה יומית: תגמולי שותפים שנדחו עד סגירת החודש, על חשבוניות שכבר שולמו. בטוח להרצה חוזרת.
create function public.settle_partner_deferred() returns int
language plpgsql security definer set search_path = '' as $$
declare v record; n int := 0;
begin
  for v in select distinct ii.invoice_id from public.invoice_items ii
             join public.invoices i on i.id = ii.invoice_id and i.status = 'paid'
             join public.commission_ledger l on l.id = ii.ledger_id
             join public.referrals r on r.referred_org_id = l.store_org_id and r.program = 'partner' and r.status = 'active'
            where not exists (select 1 from public.referral_rewards rr where rr.ledger_id = ii.ledger_id and rr.referrer_org_id = r.referrer_org_id)
              and i.paid_at > now() - interval '18 months' loop
    n := n + public.settle_invoice_rewards(v.invoice_id);
  end loop;
  perform public.settle_reward_reversals();
  return n;
end $$;
select cron.schedule('partner-rewards', '37 4 * * *', 'select public.settle_partner_deferred()');

-- תשלום ליתרה של שותף מוקפא חסום עד בירור
create function public.reward_payout_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.partner_tracks where org_id = new.org_id and status = 'frozen') then
    raise exception 'partner_frozen' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger reward_payouts_partner_guard before insert on public.reward_payouts
  for each row execute function public.reward_payout_guard();

/* ================= מחלוקות שיוך ================= */
create table public.partner_disputes (
  id uuid primary key default gen_random_uuid(),
  store_org_id uuid not null references public.organizations(id),
  opened_by_org uuid not null references public.organizations(id),
  claimed_partner_org uuid references public.organizations(id),
  reason text not null check (char_length(reason) between 5 and 2000),
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected')),
  resolution text check (char_length(resolution) <= 2000),
  opened_by uuid,
  opened_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  due_at timestamptz not null default now() + interval '20 days'   -- 14 ימי עסקים
);
alter table public.partner_disputes enable row level security;

/* ================= פעולות ================= */
create function public.require_member(p_org uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

-- בקשת הצטרפות: יוצרת פעילות מסוג שותף עם המסלולים המבוקשים, בהמתנה לאישור הנהלה.
create function public.partner_apply(p_name text, p_website_url text, p_tracks text[], p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; t text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not (public.setting_bool('partners_open') or public.is_platform_admin()
          or exists (select 1 from public.signup_allowlist s join auth.users u on lower(u.email) = lower(s.email) where u.id = v_uid)) then
    raise exception 'partners_closed' using errcode = '42501';
  end if;
  if p_tracks is null or cardinality(p_tracks) = 0 or not (p_tracks <@ array['referral', 'technology']) then
    raise exception 'invalid_track' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 or char_length(btrim(p_name)) > 80 then raise exception 'invalid_name' using errcode = '22023'; end if;
  select o.id into v_id from public.organizations o join public.memberships m on m.org_id = o.id
   where o.type = 'partner' and m.user_id = v_uid limit 1;
  if v_id is null then
    if (select count(*) from public.memberships where user_id = v_uid) >= 10 then raise exception 'too_many_orgs' using errcode = '54000'; end if;
    insert into public.organizations(type, name, slug, website_url, is_test)
    values ('partner', btrim(p_name), left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-'), 40) || '-' || public.random_token(6),
            public.normalize_url(p_website_url), public.current_user_is_test())
    returning id into v_id;
    insert into public.memberships(user_id, org_id, role) values (v_uid, v_id, 'owner');
    insert into public.audit_events(actor_user_id, org_id, action, target) values (v_uid, v_id, 'org.created', 'partner');
  end if;
  foreach t in array p_tracks loop
    insert into public.partner_tracks(org_id, track, note) values (v_id, t, left(p_note, 500)) on conflict do nothing;
  end loop;
  insert into public.audit_events(actor_user_id, org_id, action, details) values (v_uid, v_id, 'partner.applied', to_jsonb(p_tracks));
  return v_id;
end $$;

create function public.admin_partner_set_status(p_org uuid, p_track text, p_status text, p_breach boolean default false, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('active', 'frozen', 'ended', 'rejected') then raise exception 'invalid_status' using errcode = '22023'; end if;
  update public.partner_tracks set status = p_status, decided_at = now(), decided_by = auth.uid(),
         ended_at = case when p_status = 'ended' then now() else ended_at end,
         ended_for_breach = case when p_status = 'ended' then coalesce(p_breach, false) else ended_for_breach end
   where org_id = p_org and track = p_track;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_events(actor_user_id, org_id, action, details)
  values (auth.uid(), p_org, 'partner.status', jsonb_build_object('track', p_track, 'status', p_status, 'breach', p_breach, 'note', p_note));
end $$;

-- גרסת תנאים חדשה (כללית או לשותף). חלה רק על חנויות שישויכו מעכשיו.
create function public.admin_partner_terms_set(p_track text, p_partner uuid, p_tiers jsonb, p_full_months int, p_tail_months int,
                                               p_tail_bps int, p_active_days int, p_link_days int, p_connect_days int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.partner_terms(track, partner_org_id, tiers, full_months, tail_months, tail_bps, active_days, link_days, connect_days, created_by)
  values (p_track, p_partner, p_tiers, p_full_months, p_tail_months, p_tail_bps, p_active_days, p_link_days, p_connect_days, auth.uid())
  returning id into v_id;
  insert into public.audit_events(actor_user_id, org_id, action, details)
  values (auth.uid(), p_partner, 'partner.terms', jsonb_build_object('track', p_track, 'terms', v_id));
  return v_id;
end $$;

-- לוח הבקרה של השותף: רק מה שנחוץ לו. בלי הזמנות, לקוחות או מחזורי מכירות של החנויות.
create function public.partner_dashboard(p_org uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_tech boolean; v_terms public.partner_terms; v_month date := date_trunc('month', now())::date; v_active int; v_next json;
begin
  perform public.require_member(p_org);
  v_tech := exists (select 1 from public.partner_tracks where org_id = p_org and track = 'technology' and status in ('active', 'frozen'));
  select * into v_terms from public.partner_terms where id = public.partner_terms_at(p_org, case when v_tech then 'technology' else 'referral' end, now());
  select count(*) into v_active from public.referrals r
   where r.referrer_org_id = p_org and r.program = 'partner' and r.status = 'active'
     and public.partner_store_active(r.referred_org_id, p_org, v_month, v_terms.active_days);
  -- המדרגה הבאה: כמה חנויות פעילות חסרות, ומה האחוז שיחול על החנויות הנוספות בלבד
  select json_build_object('missing', (e ->> 'from')::int - v_active, 'bps', (e ->> 'bps')::int, 'from', (e ->> 'from')::int) into v_next
    from jsonb_array_elements(v_terms.tiers) e where (e ->> 'from')::int > v_active order by (e ->> 'from')::int limit 1;
  return json_build_object(
    'org', (select json_build_object('id', id, 'name', name, 'code', referral_code) from public.organizations where id = p_org),
    'tracks', coalesce((select json_agg(json_build_object('track', track, 'status', status)) from public.partner_tracks where org_id = p_org), '[]'),
    'terms', json_build_object('track', v_terms.track, 'tiers', v_terms.tiers, 'full_months', v_terms.full_months,
                               'tail_months', v_terms.tail_months, 'tail_bps', v_terms.tail_bps, 'active_days', v_terms.active_days),
    'active_stores', v_active,
    'current_bps', coalesce(public.tier_bps(v_terms.tiers, greatest(v_active, 1)), 0),
    'next_tier', v_next,
    'earned', coalesce((select json_agg(json_build_object('currency', currency, 'total', total, 'this_month', this_month))
                          from (select currency, sum(amount_minor) as total,
                                       sum(amount_minor) filter (where created_at >= v_month) as this_month
                                  from public.referral_rewards where referrer_org_id = p_org group by currency) x), '[]'),
    'balance', coalesce((select json_agg(json_build_object('currency', c, 'amount', public.wallet_balance_minor(p_org, c)))
                           from (select distinct currency as c from public.referral_rewards where referrer_org_id = p_org) y), '[]'),
    'stores', coalesce((select json_agg(s order by s.joined_at desc) from (
        select o.name, r.created_at as joined_at, r.partner_track as track,
               case when not exists (select 1 from public.store_connections c where c.org_id = o.id) then 'registered'
                    when public.first_sale_at(o.id, r.created_at) is null then 'connected'
                    when public.partner_store_active(o.id, p_org, v_month, v_terms.active_days)
                         and not exists (select 1 from public.attributions a join public.orders od on od.id = a.order_id
                                          where a.store_org_id = o.id and od.order_created_at > now() - make_interval(days => greatest(v_terms.active_days - 30, 7)))
                      then 'at_risk'
                    when public.partner_store_active(o.id, p_org, v_month, v_terms.active_days) then 'active'
                    else 'inactive' end as stage,
               case when public.service_grant_active(o.id, p_org, now()) then
                 (select json_build_object('status', c.status, 'last_sync_at', c.last_sync_at)
                    from public.store_connections c where c.org_id = o.id order by c.created_at desc limit 1) end as connection
          from public.referrals r join public.organizations o on o.id = r.referred_org_id
         where r.referrer_org_id = p_org and r.program = 'partner' and r.status = 'active') s), '[]'),
    'funnel', json_build_object(
       'signups', (select count(*) from public.referrals where referrer_org_id = p_org and program = 'partner'),
       'connected', (select count(*) from public.referrals r where r.referrer_org_id = p_org and r.program = 'partner'
                       and exists (select 1 from public.store_connections c where c.org_id = r.referred_org_id)),
       'with_sales', (select count(*) from public.referrals r where r.referrer_org_id = p_org and r.program = 'partner'
                        and public.first_sale_at(r.referred_org_id, r.created_at) is not null),
       'active', v_active));
end $$;

-- החנות רואה אילו שותפים מורשים לראות את מצב החיבור שלה, ויכולה לבטל בכל רגע.
create function public.store_partner_grants(p_store uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_member(p_store);
  return coalesce((select json_agg(json_build_object('partner_org_id', g.partner_org_id, 'name', o.name, 'granted_at', g.granted_at))
                     from public.store_service_grants g join public.organizations o on o.id = g.partner_org_id
                    where g.store_org_id = p_store and g.revoked_at is null), '[]');
end $$;

create function public.store_revoke_partner(p_store uuid, p_partner uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_member(p_store);
  update public.store_service_grants set revoked_at = now(), revoked_by = auth.uid()
   where store_org_id = p_store and partner_org_id = p_partner and revoked_at is null;
  insert into public.audit_events(actor_user_id, org_id, action, target) values (auth.uid(), p_store, 'partner.access_revoked', p_partner::text);
end $$;

create function public.partner_dispute_open(p_org uuid, p_store uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.require_member(p_org);
  insert into public.partner_disputes(store_org_id, opened_by_org, claimed_partner_org, reason, opened_by)
  values (p_store, p_org, case when (select type from public.organizations where id = p_org) = 'partner' then p_org end, p_reason, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.admin_partner_dispute_resolve(p_dispute uuid, p_accept boolean, p_resolution text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.partner_disputes; v_track text; v_prev uuid;
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.partner_disputes set status = case when p_accept then 'accepted' else 'rejected' end, resolution = p_resolution,
         decided_by = auth.uid(), decided_at = now()
   where id = p_dispute and status = 'open' returning * into d;
  if d.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  -- שיוך חדש חל מההכרעה והלאה בלבד: ההפניה הקודמת נחסמת, ונוצרת הפניה לשותף שזכה.
  -- המפנה הקודם נשמר ביומן הפעולות. תגמולים שכבר נרשמו לו לא משתנים.
  if p_accept and d.claimed_partner_org is not null then
    select t.track into v_track from public.partner_tracks t where t.org_id = d.claimed_partner_org and t.status = 'active'
     order by (t.track = 'technology') desc limit 1;
    if v_track is null then raise exception 'partner_not_active' using errcode = '22023'; end if;
    select referrer_org_id into v_prev from public.referrals where referred_org_id = d.store_org_id;
    update public.referrals set referrer_org_id = d.claimed_partner_org, program = 'partner', partner_track = v_track,
           terms_id = public.partner_terms_at(d.claimed_partner_org, v_track, now()), status = 'active', reward_bps = 0
     where referred_org_id = d.store_org_id;
    if not found then
      insert into public.referrals(referrer_org_id, referred_org_id, source, reward_bps) values (d.claimed_partner_org, d.store_org_id, 'import', 0);
    end if;
    if v_track = 'technology' then
      insert into public.store_service_grants(store_org_id, partner_org_id, source) values (d.store_org_id, d.claimed_partner_org, 'store')
      on conflict do nothing;
    end if;
  end if;
  insert into public.audit_events(actor_user_id, org_id, action, target, details)
  values (auth.uid(), d.store_org_id, 'partner.dispute', p_dispute::text,
        jsonb_build_object('accept', p_accept, 'resolution', p_resolution, 'previous_referrer', v_prev));
end $$;

-- ניהול: רווחיות לכל שותף — הכנסות Duosell שנגבו מהחנויות שלו, התגמולים, וההכנסה אחרי תגמולים.
create function public.admin_partners_overview() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select json_agg(x order by x.revenue desc) from (
    select o.id, o.name,
           (select json_agg(json_build_object('track', track, 'status', status)) from public.partner_tracks t where t.org_id = o.id) as tracks,
           (select count(*) from public.referrals r where r.referrer_org_id = o.id and r.program = 'partner') as stores,
           coalesce((select sum(ii.amount_minor) from public.invoice_items ii join public.invoices i on i.id = ii.invoice_id and i.status = 'paid'
                       join public.commission_ledger l on l.id = ii.ledger_id
                       join public.referrals r on r.referred_org_id = l.store_org_id and r.referrer_org_id = o.id and r.program = 'partner'), 0) as revenue,
           coalesce((select sum(amount_minor) from public.referral_rewards where referrer_org_id = o.id), 0) as rewards,
           (select count(*) from public.partner_disputes d where d.claimed_partner_org = o.id and d.status = 'open') as open_disputes
      from public.organizations o where o.type = 'partner') x), '[]');
end $$;

-- הרשאות הרצה: לקוחות מחוברים בלבד; פונקציות פנימיות סגורות.
revoke all on function public.partner_close_month(uuid, date), public.partner_share_bps(uuid, uuid), public.settle_partner_deferred(),
  public.partner_store_active(uuid, uuid, date, int), public.store_first_paid_at(uuid), public.partner_month_index(uuid, date)
  from public, anon, authenticated;
grant execute on function public.partner_apply(text, text, text[], text), public.partner_dashboard(uuid), public.store_partner_grants(uuid),
  public.store_revoke_partner(uuid, uuid), public.partner_dispute_open(uuid, uuid, text), public.admin_partner_set_status(uuid, text, text, boolean, text),
  public.admin_partner_terms_set(text, uuid, jsonb, int, int, int, int, int, int), public.admin_partner_dispute_resolve(uuid, boolean, text),
  public.admin_partners_overview() to authenticated;

-- ניהול: מחלוקות שיוך פתוחות ותנאים בתוקף, לתצוגה במסך הניהול.
create function public.admin_partner_disputes() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object('id', d.id, 'store', s.name, 'claimant', c.name, 'opened_by', ob.name,
            'current_referrer', (select o.name from public.referrals r join public.organizations o on o.id = r.referrer_org_id where r.referred_org_id = d.store_org_id),
            'reason', d.reason, 'opened_at', d.opened_at, 'due_at', d.due_at) order by d.due_at)
     from public.partner_disputes d join public.organizations s on s.id = d.store_org_id join public.organizations ob on ob.id = d.opened_by_org
     left join public.organizations c on c.id = d.claimed_partner_org where d.status = 'open'), '[]');
end $$;

create function public.admin_partner_terms() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object('id', t.id, 'track', t.track, 'partner', o.name, 'tiers', t.tiers, 'full_months', t.full_months,
            'tail_months', t.tail_months, 'tail_bps', t.tail_bps, 'active_days', t.active_days, 'link_days', t.link_days,
            'connect_days', t.connect_days, 'effective_from', t.effective_from) order by t.partner_org_id nulls first, t.track, t.effective_from desc)
     from public.partner_terms t left join public.organizations o on o.id = t.partner_org_id), '[]');
end $$;
grant execute on function public.admin_partner_disputes(), public.admin_partner_terms() to authenticated;
