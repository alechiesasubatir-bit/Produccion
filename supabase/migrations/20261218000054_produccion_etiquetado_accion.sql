-- ProdControl · 054 — accion() y sus auxiliares conocen la entidad 'etiquetado' (tabla de la 053).
-- Mismas transiciones, participaciones, cantidades en 'u', rol encargada y asignaciones que un envasado.
-- Diferencias a propósito:
--   · no tiene vencimiento (4a se saltea), ni granel, ni diferencia sin declarar (045), ni cierre de fabricación;
--   · la regla «una operaria en un solo envasado activo» no mira etiquetados ni se aplica al etiquetado
--     (una operaria puede envasar y etiquetar a la vez);
--   · no hay aviso «en cola: asigná operarias» (_avisos_asignacion y revisar_alertas no lo crean): el
--     etiquetado nace con cada envasado/fraccionado que lo pide. Sí el de «quedó sin terminar» (033).
-- Lote, producto y presentación se leen del origen: _etiquetado_origen().
-- Parches por ancla sobre pg_get_functiondef (como 045/046): cada ancla debe aparecer exactamente una vez.

-- Nombre («<producto> <presentación>») y lote de un etiquetado, leídos de su envasado/fraccionado
create or replace function produccion._etiquetado_origen(p_id uuid)
returns table (nombre text, lote text)
language sql stable security definer set search_path = '' as $$
  select concat_ws(' ', coalesce(pr.nombre, nullif(btrim(v.descripcion), '')), pe.nombre),
         coalesce(nullif(btrim(v.lote), ''), f.lote)
  from produccion.etiquetados e
  join produccion.envasados v on v.id = e.origen_id
  left join produccion.fabricaciones f on f.id = v.fabricacion_id
  left join produccion.productos pr on pr.id = coalesce(f.producto_id, v.granel_id)
  left join produccion.presentaciones pe on pe.id = coalesce(e.presentacion_id, v.presentacion_id)
  where e.id = p_id and e.origen_entidad = 'envasado'
  union all
  select concat_ws(' ', coalesce(pr.nombre, x.descripcion, x.tipo), pe.nombre), x.lote
  from produccion.etiquetados e
  join produccion.fraccionados x on x.id = e.origen_id
  left join produccion.productos pr on pr.id = x.producto_id
  left join produccion.presentaciones pe on pe.id = coalesce(e.presentacion_id, x.presentacion_id)
  where e.id = p_id and e.origen_entidad = 'fraccionado'
$$;
revoke execute on function produccion._etiquetado_origen(uuid) from public, anon, authenticated;

-- Reemplazo por ancla: falla si la ancla no aparece exactamente una vez
create function pg_temp._parche(p_fn text, p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare
  a text := replace(p_ancla, E'\r\n', E'\n');
  n int;
begin
  n := (length(p_def) - length(replace(p_def, a, ''))) / length(a);
  if n <> 1 then
    raise exception '054: %: la ancla aparece % veces (se esperaba 1): %', p_fn, n, left(a, 120);
  end if;
  return replace(p_def, a, replace(p_nuevo, E'\r\n', E'\n'));
end $$;

-- ───────────────────────────── accion() ─────────────────────────────
do $mig$
declare
  f text := 'accion';
  d text := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure);
begin
  -- entidades válidas
  d := pg_temp._parche(f, d,
    $a$p_entidad not in ('fabricacion', 'envasado', 'fraccionado')$a$,
    $a$p_entidad not in ('fabricacion', 'envasado', 'fraccionado', 'etiquetado')$a$);
  -- encargada: también el etiquetado
  d := pg_temp._parche(f, d,
    $a$if p_entidad not in ('envasado', 'fraccionado') or p_accion = 'cancelar' then$a$,
    $a$if p_entidad not in ('envasado', 'fraccionado', 'etiquetado') or p_accion = 'cancelar' then$a$);
  -- a un etiquetado entran solo operarias
  d := pg_temp._parche(f, d,
    $a$if p_entidad in ('envasado', 'fraccionado') and p_accion in ('iniciar', 'sumarse') and exists ($a$,
    $a$if p_entidad in ('envasado', 'fraccionado', 'etiquetado') and p_accion in ('iniciar', 'sumarse') and exists ($a$);
  -- 3. bloqueo de la orden
  d := pg_temp._parche(f, d,
    $a$    else
      select estado, operaria_id into v_estado, v_op
      from produccion.fraccionados where id = p_id for update;
    end if;$a$,
    $a$    elsif p_entidad = 'fraccionado' then
      select estado, operaria_id into v_estado, v_op
      from produccion.fraccionados where id = p_id for update;
    else
      select estado, operaria_id into v_estado, v_op
      from produccion.etiquetados where id = p_id for update;
    end if;$a$);
  -- 4a. el etiquetado no tiene vencimiento
  d := pg_temp._parche(f, d,
    $a$    if p_accion = 'iniciar' then
      if p_entidad = 'fabricacion' then
        select f.vencimiento$a$,
    $a$    if p_accion = 'iniciar' and p_entidad <> 'etiquetado' then
      if p_entidad = 'fabricacion' then
        select f.vencimiento$a$);
  -- 5b. iniciar requiere operaria
  d := pg_temp._parche(f, d,
    $a$if p_entidad in ('envasado', 'fraccionado') and p_accion = 'iniciar'
       and coalesce(p_empleado_id, v_op) is null then$a$,
    $a$if p_entidad in ('envasado', 'fraccionado', 'etiquetado') and p_accion = 'iniciar'
       and coalesce(p_empleado_id, v_op) is null then$a$);
  -- (047) en cola con asignadas: solo la inicia una de ellas
  d := pg_temp._parche(f, d,
    $a$if p_entidad in ('envasado', 'fraccionado') and p_accion = 'iniciar'
       and exists (select 1 from produccion.asignaciones a$a$,
    $a$if p_entidad in ('envasado', 'fraccionado', 'etiquetado') and p_accion = 'iniciar'
       and exists (select 1 from produccion.asignaciones a$a$);
  -- 7. (033) la última que la deja: pausar
  d := pg_temp._parche(f, d,
    $a$        else
          update produccion.fraccionados set estado = 'pausado' where id = p_id;
        end if;$a$,
    $a$        elsif p_entidad = 'fraccionado' then
          update produccion.fraccionados set estado = 'pausado' where id = p_id;
        else
          update produccion.etiquetados set estado = 'pausado' where id = p_id;
        end if;$a$);
  -- 7. (033) nombre de la orden en la alerta sin_operaria
  d := pg_temp._parche(f, d,
    $a$        else (
          select concat_ws(' ', 'Fraccionado de'$a$,
    $a$        when 'fraccionado' then (
          select concat_ws(' ', 'Fraccionado de'$a$);
  d := pg_temp._parche(f, d,
    $a$          left join produccion.presentaciones pe on pe.id = x.presentacion_id where x.id = p_id)
        end as nombre) q$a$,
    $a$          left join produccion.presentaciones pe on pe.id = x.presentacion_id where x.id = p_id)
        else (
          select concat_ws(' ', 'Etiquetado de', o.nombre) from produccion._etiquetado_origen(p_id) o)
        end as nombre) q$a$);
  -- 7. fila devuelta al sumarse/salir
  d := pg_temp._parche(f, d,
    $a$      else
        select to_jsonb(t.*) into v_fila from produccion.fraccionados t where t.id = p_id;
      end if;$a$,
    $a$      elsif p_entidad = 'fraccionado' then
        select to_jsonb(t.*) into v_fila from produccion.fraccionados t where t.id = p_id;
      else
        select to_jsonb(t.*) into v_fila from produccion.etiquetados t where t.id = p_id;
      end if;$a$);
  -- 7. transición de la orden
  d := pg_temp._parche(f, d,
    $a$    else
      update produccion.fraccionados t set$a$,
    $a$    elsif p_entidad = 'fraccionado' then
      update produccion.fraccionados t set$a$);
  d := pg_temp._parche(f, d,
    $a$      returning to_jsonb(t.*) into v_fila;
    end if;

    -- 8. Participaciones$a$,
    $a$      returning to_jsonb(t.*) into v_fila;
    else
      update produccion.etiquetados t set
        estado      = v_nuevo,
        inicio      = case when p_accion = 'iniciar' then coalesce(t.inicio, now()) else t.inicio end,
        operaria_id = case when p_accion = 'iniciar' then coalesce(t.operaria_id, p_empleado_id) else t.operaria_id end,
        fin         = case when p_accion in ('finalizar', 'cancelar') then now() else t.fin end
      where t.id = p_id
      returning to_jsonb(t.*) into v_fila;
    end if;

    -- 8. Participaciones$a$);
  -- (047) quien entra deja de estar en espera
  d := pg_temp._parche(f, d,
    $a$if p_entidad in ('envasado', 'fraccionado') and p_accion in ('iniciar', 'sumarse') then
      delete from produccion.asignaciones$a$,
    $a$if p_entidad in ('envasado', 'fraccionado', 'etiquetado') and p_accion in ('iniciar', 'sumarse') then
      delete from produccion.asignaciones$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── _sin_nadie ─────────────────────────────
do $mig$
declare
  f text := '_sin_nadie';
  d text := pg_get_functiondef('produccion._sin_nadie(text, uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$else                    (select x.estado = 'pausado' from produccion.fraccionados x where x.id = p_id)$a$,
    $a$when 'fraccionado' then (select x.estado = 'pausado' from produccion.fraccionados x where x.id = p_id)
      else                    (select e.estado = 'pausado' from produccion.etiquetados e where e.id = p_id)$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── asignar_en_espera ─────────────────────────────
do $mig$
declare
  f text := 'asignar_en_espera';
  d text := pg_get_functiondef('produccion.asignar_en_espera(text, uuid, uuid[], uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$p_entidad not in ('envasado', 'fraccionado')$a$,
    $a$p_entidad not in ('envasado', 'fraccionado', 'etiquetado')$a$);
  d := pg_temp._parche(f, d,
    $a$  else
    select x.estado into v_estado from produccion.fraccionados x where x.id = p_id for update;
  end if;$a$,
    $a$  elsif p_entidad = 'fraccionado' then
    select x.estado into v_estado from produccion.fraccionados x where x.id = p_id for update;
  else
    select e.estado into v_estado from produccion.etiquetados e where e.id = p_id for update;
  end if;$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── _orden_pallet (título/estado para las alertas «quedó libre») ─────────────
-- Solo lectura del título: declarar_pallet y registrar_sobrante_merma siguen rechazando 'etiquetado'.
do $mig$
declare
  f text := '_orden_pallet';
  d text := pg_get_functiondef('produccion._orden_pallet(text, uuid, boolean)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$      where x.id = p_id;
  end if;$a$,
    $a$      where x.id = p_id;
  elsif p_entidad = 'etiquetado' then
    if p_lock then perform 1 from produccion.etiquetados e where e.id = p_id for update; end if;
    return query
      select 'Etiquetado de ' || o.nombre, o.lote, e.cantidad, e.estado
      from produccion.etiquetados e
      left join lateral produccion._etiquetado_origen(e.id) o on true
      where e.id = p_id;
  end if;$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── _ocupada_en ─────────────────────────────
do $mig$
declare
  f text := '_ocupada_en';
  d text := pg_get_functiondef('produccion._ocupada_en(uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$select 1 from produccion.fraccionados x where x.id = p.entidad_id and x.estado = 'activo')))$a$,
    $a$select 1 from produccion.fraccionados x where x.id = p.entidad_id and x.estado = 'activo'))
        or (p.entidad = 'etiquetado' and exists (
              select 1 from produccion.etiquetados e where e.id = p.entidad_id and e.estado = 'activo')))$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── _libres_orden / _libres_participacion y sus triggers ─────────────
do $mig$
declare
  f text := '_libres_orden';
  d text := pg_get_functiondef('produccion._libres_orden()'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$case tg_table_name when 'envasados' then 'envasado' else 'fraccionado' end$a$,
    $a$case tg_table_name when 'envasados' then 'envasado' when 'etiquetados' then 'etiquetado' else 'fraccionado' end$a$);
  execute d;

  f := '_libres_participacion';
  d := pg_get_functiondef('produccion._libres_participacion()'::regprocedure);
  d := pg_temp._parche(f, d,
    $a$select 1 from produccion.fraccionados x where x.id = new.entidad_id and x.estado = 'activo')) then$a$,
    $a$select 1 from produccion.fraccionados x where x.id = new.entidad_id and x.estado = 'activo'))
     or (new.entidad = 'etiquetado' and exists (
           select 1 from produccion.etiquetados e where e.id = new.entidad_id and e.estado = 'activo')) then$a$);
  execute d;
end
$mig$;

create trigger libres_borrado after delete on produccion.etiquetados
  for each row execute function produccion._libres_orden();
create trigger libres_estado after update of estado on produccion.etiquetados
  for each row when (old.estado is distinct from new.estado) execute function produccion._libres_orden();

drop trigger libres_participacion_abre on produccion.participaciones;
create trigger libres_participacion_abre after insert on produccion.participaciones
  for each row when (new.hasta is null and new.entidad in ('envasado', 'fraccionado', 'etiquetado'))
  execute function produccion._libres_participacion();
drop trigger libres_participacion_cierra on produccion.participaciones;
create trigger libres_participacion_cierra after update of hasta on produccion.participaciones
  for each row when (old.hasta is null and new.hasta is not null and new.entidad in ('envasado', 'fraccionado', 'etiquetado'))
  execute function produccion._libres_participacion();

-- ───────────────────────────── pausa_general ─────────────────────────────
do $mig$
declare
  f text := 'pausa_general';
  d text := pg_get_functiondef('produccion.pausa_general(jsonb)'::regprocedure);
begin
  -- órdenes en alcance: los etiquetados al final del orden fijo de locks
  d := pg_temp._parche(f, d,
    $a$            where r.estado in ('activo', 'pausado') order by r.id for update) x
    loop$a$,
    $a$            where r.estado in ('activo', 'pausado') order by r.id for update) x
      union all
      select 'etiquetado', x.id, x.estado = 'activo'
      from (select e.id, e.estado from produccion.etiquetados e
            where e.estado in ('activo', 'pausado') order by e.id for update) x
    loop$a$);
  d := pg_temp._parche(f, d,
    $a$        else
          update produccion.fraccionados set estado = 'pausado' where id = v_o.id;
        end if;$a$,
    $a$        elsif v_o.entidad = 'fraccionado' then
          update produccion.fraccionados set estado = 'pausado' where id = v_o.id;
        else
          update produccion.etiquetados set estado = 'pausado' where id = v_o.id;
        end if;$a$);
  d := pg_temp._parche(f, d,
    $a$          else
            select concat_ws(' ', coalesce(pr.nombre, r.descripcion, r.tipo), pe.nombre) into v_orden$a$,
    $a$          elsif v_o.entidad = 'etiquetado' then
            select 'Etiquetado de ' || o.nombre into v_orden from produccion._etiquetado_origen(v_o.id) o;
          else
            select concat_ws(' ', coalesce(pr.nombre, r.descripcion, r.tipo), pe.nombre) into v_orden$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── arranque_general ─────────────────────────────
do $mig$
declare
  f text := 'arranque_general';
  d text := pg_get_functiondef('produccion.arranque_general(jsonb)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$case x.entidad when 'envasado' then 1 when 'fabricacion' then 2 else 3 end$a$,
    $a$case x.entidad when 'envasado' then 1 when 'fabricacion' then 2 when 'fraccionado' then 3 else 4 end$a$);
  d := pg_temp._parche(f, d,
    $a$      else
        select r.estado, concat_ws(' ', coalesce(pr.nombre, r.descripcion, r.tipo), pe.nombre)$a$,
    $a$      elsif v_o.entidad = 'etiquetado' then
        select e.estado, 'Etiquetado de ' || o.nombre into v_estado, v_orden
        from produccion.etiquetados e
        left join lateral produccion._etiquetado_origen(e.id) o on true
        where e.id = v_o.entidad_id
        for update of e;
      else
        select r.estado, concat_ws(' ', coalesce(pr.nombre, r.descripcion, r.tipo), pe.nombre)$a$);
  -- las operarias del etiquetado también se bloquean (no se les aplica «un solo envasado activo»)
  d := pg_temp._parche(f, d,
    $a$if v_o.entidad in ('envasado', 'fraccionado') then
        v_ops_env := v_ops_env$a$,
    $a$if v_o.entidad in ('envasado', 'fraccionado', 'etiquetado') then
        v_ops_env := v_ops_env$a$);
  d := pg_temp._parche(f, d,
    $a$      else
        update produccion.fraccionados set estado = 'activo' where id = v_o.entidad_id;
      end if;$a$,
    $a$      elsif v_o.entidad = 'fraccionado' then
        update produccion.fraccionados set estado = 'activo' where id = v_o.entidad_id;
      else
        update produccion.etiquetados set estado = 'activo' where id = v_o.entidad_id;
      end if;$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── corregir_cantidad ─────────────────────────────
-- (el etiquetado no tiene producto: unidad 'u' como todo lo que no es fabricación)
do $mig$
declare
  f text := 'corregir_cantidad';
  d text := pg_get_functiondef('produccion.corregir_cantidad(uuid, numeric, text)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$else (select x.producto_id from produccion.fraccionados x where x.id = v_p.entidad_id)$a$,
    $a$when 'fraccionado' then (select x.producto_id from produccion.fraccionados x where x.id = v_p.entidad_id)$a$);
  execute d;
end
$mig$;

-- ───────────────────────────── _push_orden / _push_evento ─────────────────────────────
do $mig$
declare
  f text := '_push_orden';
  d text := pg_get_functiondef('produccion._push_orden(text, uuid)'::regprocedure);
begin
  d := pg_temp._parche(f, d,
    $a$    where p_entidad = 'fraccionado' and x.id = p_id
  ) o$a$,
    $a$    where p_entidad = 'fraccionado' and x.id = p_id
    union all
    select 'Etiquetado de ' || e.nombre, e.lote
    from produccion._etiquetado_origen(p_id) e
    where p_entidad = 'etiquetado'
  ) o$a$);
  execute d;

  f := '_push_evento';
  d := pg_get_functiondef('produccion._push_evento()'::regprocedure);
  d := pg_temp._parche(f, d,
    $a$        else 'Fraccionado terminado'$a$,
    $a$        when 'fraccionado' then 'Fraccionado terminado'
        else 'Etiquetado terminado'$a$);
  execute d;
end
$mig$;

drop function pg_temp._parche(text, text, text, text);
