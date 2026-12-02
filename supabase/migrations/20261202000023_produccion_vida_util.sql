-- ProdControl · 023 — vida útil por producto: el vencimiento se pone solo al iniciar.
-- Spec: docs/superpowers/specs/2026-12-02-vida-util-vencimientos-design.md
-- Secciones: 1. Datos · 2. Fechas · 3. set_vencimiento_orden y v_tareas · 4. accion()

-- 1. Datos -------------------------------------------------------------------
-- productos tiene grant a nivel tabla para authenticated (cubre la columna nueva) y la RLS
-- productos_editar ya limita la escritura al panel.
alter table produccion.productos
  add column vida_util_meses int check (vida_util_meses between 1 and 120);
comment on column produccion.productos.vida_util_meses is
  'Meses de vida útil desde que se inicia la orden; null = el vencimiento se carga a mano';

-- envasado: solo se usa cuando la fabricación del tanque no tiene fecha (granel de stock)
alter table produccion.envasados add column vencimiento date;
alter table produccion.fraccionados add column vencimiento date;

-- 2. Fechas ------------------------------------------------------------------
create function produccion._hoy_uy() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Montevideo')::date
$$;

-- fin de mes lo resuelve Postgres: 31/01 + 1 mes = 28/02
create function produccion._vencimiento_desde(p_dia date, p_meses int) returns date
language sql immutable set search_path = '' as $$
  select (p_dia + make_interval(months => p_meses))::date
$$;

-- 3. set_vencimiento_orden ------------------------------------------------------
-- Como set_vencimiento (014) pero para las tres entidades. En envasado solo si la fabricación del
-- tanque no tiene fecha (si la tiene, el vencimiento es el del granel: NO_EDITABLE).
create function produccion.set_vencimiento_orden(
  p_entidad text,
  p_id uuid,
  p_fecha date,
  p_empleado_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_panel  boolean := produccion.es_panel();
  v_planta boolean := produccion.es_planta();
  v_disp   text;
  v_estado text;
  v_antes  date;
  v_fab_v  date;
begin
  if not (v_panel or v_planta) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  if p_fecha is null or p_entidad is null or p_entidad not in ('fabricacion', 'envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  if not v_panel then
    if p_empleado_id is null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    if not exists (
      select 1 from produccion.operarias o
      join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_empleado_id and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
    end if;
    select email into v_disp from public.perfiles where id = auth.uid();
  end if;

  if p_entidad = 'fabricacion' then
    select f.estado, f.vencimiento into v_estado, v_antes
    from produccion.fabricaciones f where f.id = p_id for update;
  elsif p_entidad = 'envasado' then
    select v.estado, v.vencimiento, f.vencimiento into v_estado, v_antes, v_fab_v
    from produccion.envasados v
    left join produccion.fabricaciones f on f.id = v.fabricacion_id
    where v.id = p_id for update of v;
  else
    select x.estado, x.vencimiento into v_estado, v_antes
    from produccion.fraccionados x where x.id = p_id for update;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado in ('finalizada', 'cancelada', 'finalizado', 'cancelado') then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', v_estado));
  end if;
  if p_entidad = 'envasado' and v_fab_v is not null then
    return jsonb_build_object('ok', false, 'codigo', 'NO_EDITABLE', 'detalle', null);
  end if;
  if not v_panel
     and exists (select 1 from produccion.participaciones pa
                 where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null)
     and not exists (select 1 from produccion.participaciones pa
                     where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null
                       and pa.empleado_id = p_empleado_id) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_PARTICIPA', 'detalle', null);
  end if;

  -- el evento lo deja esta función (con empleado y antes/después): el trigger de 007 no duplica
  perform set_config('produccion.evento_manual', '1', true);
  if p_entidad = 'fabricacion' then
    update produccion.fabricaciones set vencimiento = p_fecha where id = p_id;
  elsif p_entidad = 'envasado' then
    update produccion.envasados set vencimiento = p_fecha where id = p_id;
  else
    update produccion.fraccionados set vencimiento = p_fecha where id = p_id;
  end if;
  perform set_config('produccion.evento_manual', '', true);

  insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
  values (p_entidad, p_id, 'editar', p_empleado_id, auth.uid(), v_disp,
    jsonb_build_object('vencimiento', jsonb_build_object('antes', v_antes, 'despues', p_fecha)));

  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function produccion.set_vencimiento_orden(text, uuid, date, uuid) from public, anon;
grant execute on function produccion.set_vencimiento_orden(text, uuid, date, uuid) to authenticated;

-- v_tareas (de 017): vencimiento efectivo (envasado: el del tanque o, si no tiene, el suyo;
-- fraccionado: el suyo) y, al final, el plazo del producto.
create or replace view produccion.v_tareas with (security_invoker = true) as
select
  'fabricacion'::text as entidad, f.id, f.estado,
  p.nombre as producto, p.color, t.codigo as tanque_codigo,
  null::text as presentacion, null::int as cantidad, f.litros, f.lote, null::text as descripcion,
  f.operaria_id as operaria_1, null::uuid as operaria_2,
  true as listo, f.inicio, te.min_efectivos, f.estado = 'fabricando' as corriendo, f.created_at,
  mp.mp_total, mp.mp_completas, p.tipo as producto_tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fabricacion' and pa.entidad_id = f.id and pa.hasta is null) as operarias, null::text as etiqueta, f.vencimiento,
  ctl.control_intento, ctl.control_rechazo,
  null::text as lote_doc, 0 as consumibles_total, 0 as consumibles_con_lote,
  p.vida_util_meses
from produccion.fabricaciones f
join produccion.productos p on p.id = f.producto_id
join produccion.tanques t on t.id = f.tanque_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fabricacion' and te.entidad_id = f.id
cross join lateral (
  select count(*)::int as mp_total,
         (count(*) filter (where nullif(trim(m.lote), '') is not null and m.pesado))::int as mp_completas
  from produccion.fabricacion_mp m
  where m.fabricacion_id = f.id
) mp
cross join lateral (
  select (count(*) + 1)::int as control_intento,
    case when f.estado in ('fabricando', 'pausada')
      and (select c2.resultado from produccion.controles c2 where c2.fabricacion_id = f.id order by c2.intento desc limit 1) = 'rechazado'
    then (select ev.datos->>'motivo' from produccion.eventos ev
          where ev.entidad = 'fabricacion' and ev.entidad_id = f.id and ev.accion = 'rechazar'
          order by ev.at desc, ev.id desc limit 1) end as control_rechazo
  from produccion.controles c where c.fabricacion_id = f.id
) ctl
where f.estado in ('cola', 'fabricando', 'pausada', 'en_control')
union all
select
  'envasado', v.id, v.estado,
  p.nombre, p.color, t.codigo,
  pe.nombre, v.cantidad, f.litros, f.lote, v.descripcion,
  v.operaria_1, v.operaria_2,
  f.estado = 'para_envasar', v.inicio, te.min_efectivos, v.estado = 'activo', v.created_at,
  0, 0, p.tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'envasado' and pa.entidad_id = v.id and pa.hasta is null), (select e.nombre from produccion.etiquetas e where e.id = v.etiqueta_id),
  coalesce(f.vencimiento, v.vencimiento),
  null::int, null::text,
  v.lote,
  (select count(*)::int from produccion.consumibles c where c.entidad = 'envasado' and c.entidad_id = v.id),
  (select count(*)::int from produccion.consumibles c where c.entidad = 'envasado' and c.entidad_id = v.id and c.lote is not null),
  p.vida_util_meses
from produccion.envasados v
join produccion.fabricaciones f on f.id = v.fabricacion_id
join produccion.productos p on p.id = f.producto_id
join produccion.tanques t on t.id = f.tanque_id
join produccion.presentaciones pe on pe.id = v.presentacion_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'envasado' and te.entidad_id = v.id
where v.estado in ('cola', 'activo', 'pausado')
union all
select
  'fraccionado', x.id, x.estado,
  p.nombre, p.color, null::text,
  pe.nombre, x.cantidad, null::numeric, x.lote, x.descripcion,
  x.operaria_id, null::uuid,
  true, x.inicio, te.min_efectivos, x.estado = 'activo', x.created_at,
  0, 0, p.tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.hasta is null), (select e.nombre from produccion.etiquetas e where e.id = x.etiqueta_id),
  x.vencimiento,
  null::int, null::text,
  x.lote,
  (select count(*)::int from produccion.consumibles c where c.entidad = 'fraccionado' and c.entidad_id = x.id),
  (select count(*)::int from produccion.consumibles c where c.entidad = 'fraccionado' and c.entidad_id = x.id and c.lote is not null),
  p.vida_util_meses
from produccion.fraccionados x
left join produccion.productos p on p.id = x.producto_id
left join produccion.presentaciones pe on pe.id = x.presentacion_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fraccionado' and te.entidad_id = x.id
where x.estado in ('cola', 'activo', 'pausado');

-- 4. accion() ----------------------------------------------------------------
-- Se parchea la definición vigente (021 + 022) como en 022: el bloque «4a» de 022 (solo fabricación,
-- solo bloquear) se reemplaza por uno que cubre las tres entidades y pone la fecha por el plazo.
-- La fecha automática queda dentro del bloque de negocio: si después falla otra regla (p. ej.
-- OPERARIA_REQUERIDA), se revierte junto con todo lo demás.
do $mig$
declare
  v_def   text;
  v_ancla text;
  v_nuevo text;
begin
  v_def := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb)'::regprocedure);

  -- variables nuevas
  v_ancla := E'  v_ev        record;\n';
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '023: ancla de declare no encontrada una sola vez';
  end if;
  v_def := replace(v_def, v_ancla, v_ancla || E'  v_venc      date;\n  v_meses     int;\n');

  -- bloque 4a
  v_ancla := E'    -- 4a. Vencimiento: desde la tablet no se inicia una fabricación sin fecha de vencimiento\n'
          || E'    if p_entidad = ''fabricacion'' and p_accion = ''iniciar'' and not v_panel\n'
          || E'       and (select f.vencimiento from produccion.fabricaciones f where f.id = p_id) is null then\n'
          || E'      raise exception using errcode = ''PC001'', message = ''VENCIMIENTO_FALTA'';\n'
          || E'    end if;\n';
  v_nuevo := $b$    -- 4a. Vencimiento (023): sin fecha, la pone el plazo del producto (hoy en Montevideo + meses);
    -- sin plazo, desde la tablet no se inicia (VENCIMIENTO_FALTA) y el panel inicia sin fecha.
    -- Envasado: la fecha efectiva es la de la fabricación del tanque o, si no tiene, la suya.
    if p_accion = 'iniciar' then
      if p_entidad = 'fabricacion' then
        select f.vencimiento, pr.vida_util_meses into v_venc, v_meses
        from produccion.fabricaciones f
        join produccion.productos pr on pr.id = f.producto_id
        where f.id = p_id;
      elsif p_entidad = 'envasado' then
        select coalesce(f.vencimiento, v.vencimiento), pr.vida_util_meses into v_venc, v_meses
        from produccion.envasados v
        join produccion.fabricaciones f on f.id = v.fabricacion_id
        join produccion.productos pr on pr.id = f.producto_id
        where v.id = p_id;
      else
        select x.vencimiento, pr.vida_util_meses into v_venc, v_meses
        from produccion.fraccionados x
        left join produccion.productos pr on pr.id = x.producto_id
        where x.id = p_id;
      end if;

      if v_venc is null and v_meses is not null then
        v_venc := produccion._vencimiento_desde(produccion._hoy_uy(), v_meses);
        -- el evento lo deja este bloque: el trigger de 007 no duplica
        perform set_config('produccion.evento_manual', '1', true);
        if p_entidad = 'fabricacion' then
          update produccion.fabricaciones set vencimiento = v_venc where id = p_id;
        elsif p_entidad = 'envasado' then
          update produccion.envasados set vencimiento = v_venc where id = p_id;
        else
          update produccion.fraccionados set vencimiento = v_venc where id = p_id;
        end if;
        perform set_config('produccion.evento_manual', '', true);
        insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)
        values (p_entidad, p_id, 'editar', p_empleado_id, auth.uid(), v_disp,
          jsonb_build_object('vencimiento', jsonb_build_object('antes', null, 'despues', v_venc),
                             'auto', true, 'meses', v_meses));
      elsif v_venc is null and not v_panel then
        raise exception using errcode = 'PC001', message = 'VENCIMIENTO_FALTA';
      end if;
    end if;
$b$;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '023: bloque 4a de 022 no encontrado una sola vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo);
end
$mig$;
