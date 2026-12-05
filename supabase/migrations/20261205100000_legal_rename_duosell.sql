-- Brand rename LINKUP → Duosell (WordPress.org flagged "LINKUP" as another entity's registered mark).
-- For every published legal document that mentions LINKUP: a new version with the same text, the name replaced,
-- the version label's minor number raised, and one closing sentence saying the service was previously called LINKUP
-- and the change does not alter the terms. No re-acceptance: nothing in the terms changes. Operator unchanged.
-- Approved by the owner in chat before applying.
do $$
declare d record; v_body text; v_label text; v_note text;
begin
  for d in
    select l.* from public.legal_documents l
     where l.status = 'published'
       and l.version = (select max(x.version) from public.legal_documents x
                         where x.doc_key = l.doc_key and x.locale = l.locale and x.status = 'published')
       and (l.body like '%LINKUP%' or l.title like '%LINKUP%')
  loop
    v_body := replace(d.body, 'LINKUP', 'Duosell');
    -- "גרסה 1.1 |" / "Version 1.1 |" → minor + 1
    v_label := substring(v_body from '(?:גרסה|Version) ([0-9]+\.[0-9]+) \|');
    if v_label is not null then
      v_body := regexp_replace(v_body, '((?:גרסה|Version) )([0-9]+)\.([0-9]+)( \|)',
                  '\1' || split_part(v_label, '.', 1) || '.' || (split_part(v_label, '.', 2)::int + 1) || '\4');
    end if;
    v_note := case when d.locale = 'he'
      then E'\n\nהשירות נקרא בעבר LINKUP. שינוי השם אינו משנה דבר בתנאים אלה.'
      else E'\n\nThe service was previously called LINKUP. The name change does not change anything in these terms.' end;
    insert into public.legal_documents (doc_key, locale, version, title, body, audience, sort_order, requires_reacceptance,
                                        status, effective_from, published_at)
    values (d.doc_key, d.locale, d.version + 1, replace(d.title, 'LINKUP', 'Duosell'), v_body || v_note,
            d.audience, d.sort_order, false, 'published', now(), now())
    on conflict (doc_key, locale, version) do nothing;
  end loop;

  insert into public.audit_events(action, target, details)
  values ('legal.published', 'brand-rename', jsonb_build_object('reason', 'brand renamed LINKUP -> Duosell; text unchanged otherwise'));
end $$;
