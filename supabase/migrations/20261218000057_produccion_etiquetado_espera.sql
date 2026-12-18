-- ProdControl · 057 — la espera de etiquetado es independiente de la de envasado/fraccionado.
-- Una operaria puede envasar y etiquetar a la vez (spec 2026-12-18-etiquetado-design.md), así que también puede
-- esperar a la vez un envasado/fraccionado y un etiquetado. «Carril» de una asignación: 'etiquetado' si
-- entidad = 'etiquetado', si no 'orden'. A lo sumo una asignación por operaria y por carril (antes: una sola).
--   · asignar_en_espera mueve (y devuelve en «movidas») solo las esperas del mismo carril;
--   · quitar_asignacion acepta el carril (p_entidad); sin él quita todas, como antes;
--   · accion() y _libres_participacion ya borran solo la espera de la orden en la que se entra (por entidad_id),
--     _revisar_libres/_revisar_alerta_libre recorren por orden y v_flujo/v_etiquetados filtran por entidad:
--     no cambian.

-- 1. una por carril -------------------------------------------------------------------------------------------
alter table produccion.asignaciones drop constraint asignaciones_empleado_id_key;
create unique index asignaciones_empleado_etiquetado_uk on produccion.asignaciones (empleado_id)
  where entidad = 'etiquetado';
create unique index asignaciones_empleado_orden_uk on produccion.asignaciones (empleado_id)
  where entidad <> 'etiquetado';

-- Reemplazo por ancla: falla si la ancla no aparece exactamente una vez
create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '057: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 2. asignar_en_espera: mover solo dentro del carril ----------------------------------------------------------
do $mig$
declare
  f text := 'asignar_en_espera';
  d text := pg_get_functiondef('produccion.asignar_en_espera(text, uuid, uuid[], uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$  where a.empleado_id = any (v_emps) and a.entidad_id <> p_id;
  delete from produccion.asignaciones a where a.empleado_id = any (v_emps) and a.entidad_id <> p_id;$a$,
    $a$  where a.empleado_id = any (v_emps) and a.entidad_id <> p_id
    and (a.entidad = 'etiquetado') = (p_entidad = 'etiquetado');  -- (057) solo el mismo carril
  delete from produccion.asignaciones a where a.empleado_id = any (v_emps) and a.entidad_id <> p_id
    and (a.entidad = 'etiquetado') = (p_entidad = 'etiquetado');$a$);
  -- sin target: el árbitro es el índice único parcial del carril (las del mismo carril ya se borraron arriba;
  -- solo puede chocar con la que ya estaba en esta orden)
  d := pg_temp._parche(f, d,
    $a$  on conflict (empleado_id) do nothing;$a$,
    $a$  on conflict do nothing;$a$);
  execute d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);

-- 3. quitar_asignacion: con carril ---------------------------------------------------------------------------
-- p_entidad: la entidad de la orden de la que se la saca ('envasado'/'fraccionado' = carril orden,
-- 'etiquetado' = carril etiquetado). Null: todas sus esperas (como en 047).
drop function produccion.quitar_asignacion(uuid, uuid);
create function produccion.quitar_asignacion(p_empleado uuid, p_registra uuid default null, p_entidad text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.es_panel() then
    if not produccion.es_encargada() or p_registra is null or not exists (
      select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  end if;
  if p_entidad is not null and p_entidad not in ('envasado', 'fraccionado', 'etiquetado') then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  delete from produccion.asignaciones a
  where a.empleado_id = p_empleado
    and (p_entidad is null or (a.entidad = 'etiquetado') = (p_entidad = 'etiquetado'));
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function produccion.quitar_asignacion(uuid, uuid, text) from public, anon;
grant execute on function produccion.quitar_asignacion(uuid, uuid, text) to authenticated;
