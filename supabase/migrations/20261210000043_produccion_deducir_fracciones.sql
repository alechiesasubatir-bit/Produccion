-- ProdControl · 043 — la deducción de la presentación (042) acepta fracciones: «x 1/2 Kg» → 1/2 Kg (0,5 kg),
-- «x 1/4 Kg» → 1/4 Kg (0,25 kg). Antes tomaba el «2 Kg» / «4 Kg» de la fracción.
create or replace function produccion._deducir_presentacion(p_desc text)
returns table (presentacion text, contenido numeric, producto_base text)
language plpgsql immutable set search_path = '' as $$
declare
  v_patron constant text := '(?:\mx\s*)?(\d+(?:[.,]\d+)?(?:/\d+)?)\s*(ml|cc|lts?|l|kgs?|k|grs?|g|unidades)\M';
  v_d   text := btrim(regexp_replace(coalesce(p_desc, ''), '\s+', ' ', 'g'));
  v_m   text[] := regexp_match(v_d, v_patron, 'i');
  v_n   numeric;
  v_u   text;
  v_b   text := v_d;
begin
  if v_m is not null then
    v_n := case when position('/' in v_m[1]) > 0
      then split_part(v_m[1], '/', 1)::numeric / nullif(split_part(v_m[1], '/', 2)::numeric, 0)
      else replace(v_m[1], ',', '.')::numeric end;
    v_u := lower(v_m[2]);
    presentacion := v_m[1] || ' ' || v_m[2];
    contenido := case
      when v_u = 'unidades' or v_n is null then null
      when v_u in ('ml', 'cc', 'g', 'gr', 'grs') then trim_scale(round(v_n / 1000, 6))
      else trim_scale(round(v_n, 6))
    end;
    v_b := regexp_replace(v_d, v_patron, '', 'i');
  end if;
  v_b := regexp_replace(v_b, '\(\s*Rinde[^)]*\)', '', 'gi');
  producto_base := lower(btrim(regexp_replace(v_b, '\s+', ' ', 'g')));
  return next;
end $$;
revoke execute on function produccion._deducir_presentacion(text) from public, anon, authenticated;
