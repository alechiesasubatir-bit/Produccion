-- ProdControl · 060 — detalles del etiquetado como orden propia.
--   1. No se borra un envasado/fraccionado cuyo etiquetado está en marcha o pausado (quedaría un etiquetado
--      sin producto): BEFORE DELETE con ETIQUETADO_EN_CURSO (PC001), para el borrado directo; y
--      borrar_envasados_excedidos lo avisa antes con {ok:false, codigo:'ETIQUETADO_EN_CURSO'}.
--      Los etiquetados en cola se siguen cancelando al borrar la orden (059).
--   2. (front) chip del lote.
--   3. Un etiquetado que termina (cancelado por accion() o por su orden, o finalizado) no deja abiertas sus
--      alertas «quedó libre» (operaria_libre) ni «sin operaria»: _libres_orden las borra, como _avisos_asignacion
--      borra las del envasado/fraccionado cuando cambia de estado y _revisar_alerta_libre las de órdenes cerradas.
--   4. La cancelación que hace la orden deja un solo evento 'cancelar' por etiquetado: _registrar_evento no anota
--      cambios de estado (solo 'editar' con el estado igual), así que el evento manual de _etiquetado_sigue_orden
--      es el único. No hace falta parche; lo fija etiquetado_detalles.test.sql.
-- Parche por ancla sobre pg_get_functiondef (como 059): cada ancla debe aparecer exactamente una vez.

create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '060: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- 1. borrar la orden con su etiquetado en curso ------------------------------------------------------------
create function produccion._etiquetado_bloquea_borrado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from produccion.etiquetados e
             where e.origen_entidad = tg_argv[0] and e.origen_id = old.id and e.estado in ('activo', 'pausado')) then
    raise exception using errcode = 'PC001', message = 'ETIQUETADO_EN_CURSO';
  end if;
  return old;
end $$;
revoke execute on function produccion._etiquetado_bloquea_borrado() from public, anon, authenticated;

create trigger etiquetado_bloquea_borrado before delete on produccion.envasados
  for each row execute function produccion._etiquetado_bloquea_borrado('envasado');
create trigger etiquetado_bloquea_borrado before delete on produccion.fraccionados
  for each row execute function produccion._etiquetado_bloquea_borrado('fraccionado');

do $mig$
declare
  f text := 'borrar_envasados_excedidos';
  d text := pg_get_functiondef('produccion.borrar_envasados_excedidos(text, uuid, uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$  delete from produccion.consumibles where entidad = 'envasado' and entidad_id = any (v_ids);$a$,
    $a$  -- (060) un envasado sin iniciar cuyo etiquetado ya está en marcha o pausado no se borra
  if exists (select 1 from produccion.etiquetados e
             where e.origen_entidad = 'envasado' and e.origen_id = any (v_ids) and e.estado in ('activo', 'pausado')) then
    return jsonb_build_object('ok', false, 'codigo', 'ETIQUETADO_EN_CURSO', 'detalle', null);
  end if;

  delete from produccion.consumibles where entidad = 'envasado' and entidad_id = any (v_ids);$a$);
  execute d;
end
$mig$;

-- 3. alertas del etiquetado que termina ------------------------------------------------------------------
do $mig$
declare
  f text := '_libres_orden';
  d text := pg_get_functiondef('produccion._libres_orden()'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$  if new.estado in ('finalizado', 'cancelado') then
    delete from produccion.asignaciones where entidad = v_entidad and entidad_id = new.id;$a$,
    $a$  if new.estado in ('finalizado', 'cancelado') then
    delete from produccion.asignaciones where entidad = v_entidad and entidad_id = new.id;
    -- (060) el etiquetado cerrado no deja avisos abiertos (lo cancele accion() o su orden)
    if v_entidad = 'etiquetado' then
      delete from produccion.alertas
      where entidad = 'etiquetado' and entidad_id = new.id and tipo in ('operaria_libre', 'sin_operaria');
    end if;$a$);
  execute d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);
