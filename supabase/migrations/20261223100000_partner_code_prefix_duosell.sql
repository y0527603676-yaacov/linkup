-- קופונים חדשים למשפיענים ששמם לא באותיות לטיניות (למשל שם בעברית) מתחילים ב-DUO במקום LINK, לפי המותג Duosell.
-- קודים קיימים לא משתנים: הם כבר נמסרו לעוקבים ונוצרו בחנויות.
create or replace function public.generate_partner_code(p_creator uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare v_base text; v_code text; i int := 0;
begin
  select upper(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 8)) into v_base
  from public.organizations where id = p_creator;
  if v_base is null or char_length(v_base) < 3 then v_base := 'DUO'; end if;
  loop
    v_code := v_base || upper(public.random_token(4));
    exit when not exists (select 1 from public.partner_codes where lower(code) = lower(v_code));
    i := i + 1;
    if i > 20 then raise exception 'code_generation_failed'; end if;
  end loop;
  return v_code;
end $$;
