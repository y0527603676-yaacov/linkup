-- Public partner-program page per store (/p/<slug>): what a creator earns and what their followers get.
-- Shareable by the store (social, story) and indexable by search engines. Only stores with a live offer appear;
-- test organizations never do. Exposes only what the catalog already shows to signed-in creators.

create or replace function public.public_store_programs()
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('slug', x.slug, 'updated_at', x.updated_at)), '[]'::json) from (
    select o.slug, greatest(o.created_at, max(op.created_at)) as updated_at
      from public.organizations o
      join public.opportunities op on op.store_org_id = o.id
     where o.type = 'store' and not o.is_test and o.slug is not null
       and op.status = 'live' and (op.ends_at is null or op.ends_at > now())
     group by o.id, o.slug, o.created_at) x;
$$;

create or replace function public.public_store_program(p_slug text)
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
           'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'description', o.description, 'website_url', o.website_url,
           'offers', (select coalesce(json_agg(json_build_object(
                          'kind', op.kind, 'title', op.title, 'description', op.description,
                          'commission_bps', op.commission_bps, 'discount_pct', op.coupon_discount_pct,
                          'attribution_days', op.attribution_days, 'auto_approve', op.auto_approve, 'ends_at', op.ends_at)
                        order by op.kind desc, op.commission_bps desc), '[]'::json)
                        from public.opportunities op
                       where op.store_org_id = o.id and op.status = 'live' and (op.ends_at is null or op.ends_at > now())),
           'partners', (select count(*) from public.agreements a where a.store_org_id = o.id and a.status = 'active'))
    from public.organizations o
   where o.slug = p_slug and o.type = 'store' and not o.is_test
     and exists (select 1 from public.opportunities op where op.store_org_id = o.id and op.status = 'live'
                  and (op.ends_at is null or op.ends_at > now()));
$$;

revoke all on function public.public_store_programs(), public.public_store_program(text) from public;
grant execute on function public.public_store_programs(), public.public_store_program(text) to anon, authenticated, service_role;
