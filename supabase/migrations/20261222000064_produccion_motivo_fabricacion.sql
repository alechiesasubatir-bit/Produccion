-- ProdControl · 064 — fabricación: pausar o dejarla pide motivo; la fabricante ya no declara litros al salir.
--
-- * accion() suma p_motivo (text, opcional). En fabricación, 'pausar' y 'salir' lo exigen
--   (MOTIVO_REQUERIDO, detalle 'fabricacion'); la Pausa General no pasa por accion() y no lo pide.
--   Se valida después de las demás reglas (sus errores salen primero) y antes de tocar nada (el raise
--   deshace el bloque).
-- * El motivo va en eventos.datos.motivo (pausar, salir y la pausa automática de quien la deja) y,
--   al salir, también en participaciones.motivo (el Historial y la ficha lo muestran por fabricante).
-- * Fabricación al salir: ya no se pide ni se guarda cantidad (las fabricantes no pueden medirla).
-- * _pausas() devuelve el motivo de cada pausa.
-- La firma cambia: se borra la accion() de 7 argumentos y se crea la de 8 (si no, PostgREST ve dos).

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '064: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

do $mig$
declare
  d text := pg_get_functiondef('produccion.accion(text,uuid,text,uuid,text,jsonb,uuid)'::regprocedure);
begin
  d := pg_temp._parche('accion', d,
    $a$p_registra uuid DEFAULT NULL::uuid)$a$,
    $a$p_registra uuid DEFAULT NULL::uuid, p_motivo text DEFAULT NULL::text)$a$);
  d := pg_temp._parche('accion', d,
    $a$  -- 1. Rol
$a$,
    $a$  p_motivo := nullif(btrim(p_motivo), '');

  -- 1. Rol
$a$);
  d := pg_temp._parche('accion', d,
    $a$    -- 7. Efectos en la orden
$a$,
    $a$    -- (064) fabricación: pausar o dejarla pide motivo
    if p_entidad = 'fabricacion' and p_accion in ('pausar', 'salir') and p_motivo is null then
      raise exception using errcode = 'PC001', message = 'MOTIVO_REQUERIDO', detail = 'fabricacion';
    end if;

    -- 7. Efectos en la orden
$a$);
  d := pg_temp._parche('accion', d,
    $a$(p_entidad = 'fabricacion' and p_accion = 'salir')$a$,
    $a$false /* (064) la fabricante ya no declara al salir */$a$);
  d := pg_temp._parche('accion', d,
    $a$cantidad = v_cant, unidad = v_uni$a$,
    $a$cantidad = v_cant, unidad = v_uni,
               motivo = case when p_accion = 'salir' and p_motivo is not null then p_motivo else motivo end$a$);
  d := pg_temp._parche('accion', d,
    $a$'pausar', p_empleado_id, auth.uid(), v_disp, '{"deja": true}')$a$,
    $a$'pausar', p_empleado_id, auth.uid(), v_disp,
                jsonb_strip_nulls(jsonb_build_object('deja', true, 'motivo', p_motivo)))$a$);
  d := pg_temp._parche('accion', d,
    $a$coalesce(v_datos, '{}'::jsonb)$a$,
    $a$coalesce(v_datos, '{}'::jsonb)
            || case when p_accion in ('pausar', 'salir') and p_motivo is not null
                    then jsonb_build_object('motivo', p_motivo) else '{}'::jsonb end$a$);
  drop function produccion.accion(text, uuid, text, uuid, text, jsonb, uuid);
  execute d;
end
$mig$;
revoke execute on function produccion.accion(text, uuid, text, uuid, text, jsonb, uuid, text) from public, anon;
grant execute on function produccion.accion(text, uuid, text, uuid, text, jsonb, uuid, text) to authenticated;

create or replace function produccion._pausas(p_entidad text, p_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('desde', p.at, 'hasta', r.at, 'motivo', p.datos->>'motivo')
                            order by p.at), '[]'::jsonb)
  from produccion.eventos p
  left join lateral (
    select min(x.at) as at
    from produccion.eventos x
    where x.entidad = p.entidad and x.entidad_id = p.entidad_id
      and x.accion in ('reanudar', 'finalizar', 'cancelar') and x.at > p.at
  ) r on true
  where p.entidad = p_entidad and p.entidad_id = p_id and p.accion = 'pausar'
$$;

drop function pg_temp._parche(text, text, text, text);
