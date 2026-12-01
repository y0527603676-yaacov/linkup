-- Cookies & attribution policy 1.1 (he + en): lists the LINKUP site's own first-party cookies, including the new
-- campaign-source cookie (lk_src) used to count sign-ups per ad without a pixel. Version 1 stays as published.
create or replace function pg_temp.must_replace(p_body text, p_from text, p_to text) returns text
language plpgsql as $$
begin
  if position(p_from in p_body) = 0 then raise exception 'cookies 1.1: anchor not found: %', left(p_from, 60); end if;
  return replace(p_body, p_from, p_to);
end $$;

insert into public.legal_documents (doc_key, locale, version, title, body, audience, sort_order, requires_reacceptance,
                                    status, effective_from, published_at)
select d.doc_key, d.locale, 2, d.title,
       case d.locale
         when 'he' then pg_temp.must_replace(pg_temp.must_replace(d.body,
           'גרסה 1.0 |', 'גרסה 1.1 |'),
           '8. שאלות פרטיות',
           E'8. באתר LINKUP עצמו נשמרות עוגיות צד ראשון בלבד: עוגיית התחברות (נחוצה להפעלת החשבון), lk_lang (השפה שנבחרה, שנה), lk_org (הפעילות האחרונה שנפתחה, שנה), ו-lk_src: כשמגיעים לאתר מקישור פרסום מתויג (utm), נשמרים בה רק שם המקור והקמפיין, עד 30 יום, כדי לספור כמה נרשמו מכל קמפיין. היא נמחקת בהרשמה. באתר אין פיקסלים או עוגיות פרסום של צד שלישי.\n9. שאלות פרטיות')
         else pg_temp.must_replace(pg_temp.must_replace(d.body,
           'Version 1.0 |', 'Version 1.1 |'),
           '8. Privacy questions',
           E'8. The LINKUP site itself sets first-party cookies only: a sign-in cookie (needed to run the account), lk_lang (chosen language, one year), lk_org (the last activity opened, one year), and lk_src: when you arrive from a tagged ad link (utm), it keeps only the source and campaign names, for up to 30 days, to count sign-ups per campaign. It is deleted at sign-up. The site has no third-party advertising pixels or cookies.\n9. Privacy questions')
       end,
       d.audience, d.sort_order, false, 'published', now(), now()
  from public.legal_documents d
 where d.doc_key = 'cookies' and d.version = 1 and d.status = 'published'
on conflict (doc_key, locale, version) do nothing;

insert into public.audit_events(action, target, details)
select 'legal.published', 'cookies', jsonb_build_object('version', 2, 'label', '1.1', 'reason', 'site first-party cookies incl. campaign source')
 where exists (select 1 from public.legal_documents where doc_key = 'cookies' and version = 2);
