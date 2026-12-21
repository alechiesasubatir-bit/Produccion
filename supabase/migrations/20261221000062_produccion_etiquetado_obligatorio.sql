-- ProdControl · 062 — todo envasado y fraccionado lleva su etiquetado (ya no se elige «Sí / No» ni la etiqueta).
--   1. etiquetados.etiqueta_id pasa a opcional: la etiqueta es la del producto y la presentación de la orden.
--   2. _etiquetado_desde_orden (055): crea el etiquetado para toda orden con cantidad > 0, tenga o no etiqueta.
--   3. v_etiquetados: left join a etiquetas; `etiqueta` = nombre de la etiqueta o, sin ella, «producto · presentación».
--      v_historial: la rama de etiquetados con left join (la columna etiqueta queda vacía).
--   4. _rellenar_etiquetados: las órdenes abiertas (cola/activo/pausado) sin ningún etiquetado reciben uno en cola.
--      Se corre al final; correrlo de nuevo no duplica.
-- Parche por ancla sobre pg_get_viewdef (como 061): cada ancla debe aparecer exactamente una vez.

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '062: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 1. etiqueta opcional ------------------------------------------------------------------------------------------
alter table produccion.etiquetados alter column etiqueta_id drop not null;

-- 2. se crea siempre --------------------------------------------------------------------------------------------
create or replace function produccion._etiquetado_desde_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cantidad is not null and new.cantidad > 0 then
    insert into produccion.etiquetados (origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad)
    values (tg_argv[0], new.id, new.etiqueta_id, new.presentacion_id, new.cantidad);
  end if;
  return null;
end $$;
revoke execute on function produccion._etiquetado_desde_orden() from public, anon, authenticated;

-- 3. vistas -----------------------------------------------------------------------------------------------------
do $mig$
declare
  d text := rtrim(pg_get_viewdef('produccion.v_etiquetados'::regclass), E'; \n');
begin
  d := pg_temp._parche('v_etiquetados', d,
    E'    e.nombre AS etiqueta,\n',
    E'    COALESCE(e.nombre, NULLIF(concat_ws('' · ''::text, o.producto, COALESCE(pe.nombre, o.presentacion)), ''''::text), ''Etiquetado''::text) AS etiqueta,\n');
  d := pg_temp._parche('v_etiquetados', d,
    E'     JOIN produccion.etiquetas e ON ((e.id = t.etiqueta_id)))',
    E'     LEFT JOIN produccion.etiquetas e ON ((e.id = t.etiqueta_id)))');
  execute 'create or replace view produccion.v_etiquetados with (security_invoker = true) as ' || d;

  d := rtrim(pg_get_viewdef('produccion.v_historial'::regclass), E'; \n');
  d := pg_temp._parche('v_historial', d,
    E'     JOIN produccion.etiquetas et ON ((et.id = g.etiqueta_id)))',
    E'     LEFT JOIN produccion.etiquetas et ON ((et.id = g.etiqueta_id)))');
  execute 'create or replace view produccion.v_historial with (security_invoker = true) as ' || d;
end
$mig$;

-- 4. órdenes abiertas -------------------------------------------------------------------------------------------
-- Una orden que ya tuvo etiquetado (aunque esté cancelado) no recibe otro: alguien lo decidió a mano.
create function produccion._rellenar_etiquetados() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with nuevas as (
    select 'envasado'::text as entidad, v.id, v.etiqueta_id, v.presentacion_id, v.cantidad
    from produccion.envasados v
    where v.estado in ('cola', 'activo', 'pausado') and v.cantidad > 0
    union all
    select 'fraccionado', x.id, x.etiqueta_id, x.presentacion_id, x.cantidad
    from produccion.fraccionados x
    where x.estado in ('cola', 'activo', 'pausado') and x.cantidad > 0
  )
  insert into produccion.etiquetados (origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad)
  select o.entidad, o.id, o.etiqueta_id, o.presentacion_id, o.cantidad
  from nuevas o
  where not exists (select 1 from produccion.etiquetados t where t.origen_entidad = o.entidad and t.origen_id = o.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function produccion._rellenar_etiquetados() from public, anon, authenticated;

select produccion._rellenar_etiquetados();

drop function pg_temp._parche(text, text, text, text);
