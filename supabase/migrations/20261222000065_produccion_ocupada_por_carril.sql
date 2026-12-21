-- ProdControl · 065 — la ocupación va por carril, como la espera (057).
-- Una operaria puede envasar o fraccionar y etiquetar a la vez (spec 2026-12-18-etiquetado-design.md). La 054 sumó
-- el etiquetado a _ocupada_en() para todas las órdenes, y un envasado en espera quedaba «Espera a: X (en
-- Etiquetado de …)», sin poder iniciarse desde el panel. Ahora:
--   · _ocupada_en(p_empleado, p_entidad): a un envasado/fraccionado solo lo frena otro envasado o fraccionado
--     activo; a un etiquetado, solo otro etiquetado activo. Sin p_entidad: cualquier orden activa (como antes).
--   · v_flujo, v_etiquetados, _revisar_alerta_libre y _revisar_libres pasan la entidad de la asignación.
-- accion() no cambia: su OPERARIA_OCUPADA ya miraba solo envasados y fraccionados.

create function produccion._ocupada_en(p_empleado uuid, p_entidad text default null)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(o.titulo, 'otra orden')
  from (
    select p.entidad, p.entidad_id from produccion.participaciones p
    where p.empleado_id = p_empleado and p.hasta is null
      and ((p.entidad = 'envasado' and coalesce(p_entidad, '') <> 'etiquetado' and exists (
              select 1 from produccion.envasados v where v.id = p.entidad_id and v.estado = 'activo'))
        or (p.entidad = 'fraccionado' and coalesce(p_entidad, '') <> 'etiquetado' and exists (
              select 1 from produccion.fraccionados x where x.id = p.entidad_id and x.estado = 'activo'))
        or (p.entidad = 'etiquetado' and (p_entidad is null or p_entidad = 'etiquetado') and exists (
              select 1 from produccion.etiquetados e where e.id = p.entidad_id and e.estado = 'activo')))
    order by p.desde desc, p.id
    limit 1
  ) q
  left join lateral produccion._orden_pallet(q.entidad, q.entidad_id) o on true
$$;
revoke execute on function produccion._ocupada_en(uuid, text) from public, anon;
grant execute on function produccion._ocupada_en(uuid, text) to authenticated;

-- vistas y funciones: _ocupada_en(a.empleado_id) → _ocupada_en(a.empleado_id, a.entidad) (a = asignaciones)
do $mig$
declare
  v text;
  d text;
  n int;
  esperadas constant jsonb := '{"v_flujo": 2, "v_etiquetados": 1, "_revisar_alerta_libre": 1, "_revisar_libres": 1}';
  viejo constant text := 'produccion._ocupada_en(a.empleado_id)';
  nuevo constant text := 'produccion._ocupada_en(a.empleado_id, a.entidad)';
begin
  foreach v in array array['v_flujo', 'v_etiquetados'] loop
    d := rtrim(pg_get_viewdef(format('produccion.%I', v)::regclass), E'; \n');
    n := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
    if n <> (esperadas->>v)::int then
      raise exception '065: %: % llamadas a _ocupada_en (se esperaban %)', v, n, esperadas->>v;
    end if;
    execute format('create or replace view produccion.%I with (security_invoker = true) as ', v) || replace(d, viejo, nuevo);
  end loop;

  foreach v in array array['_revisar_alerta_libre(text, uuid, boolean)', '_revisar_libres(uuid[], boolean)'] loop
    d := pg_get_functiondef(('produccion.' || v)::regprocedure);
    n := (length(d) - length(replace(d, viejo, ''))) / length(viejo);
    if n <> (esperadas->>split_part(v, '(', 1))::int then
      raise exception '065: %: % llamadas a _ocupada_en (se esperaban %)', v, n, esperadas->>split_part(v, '(', 1);
    end if;
    execute replace(d, viejo, nuevo);
  end loop;
end
$mig$;

-- la vieja, de un argumento: sin nadie que la use (falla si queda alguien)
drop function produccion._ocupada_en(uuid);
