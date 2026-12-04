-- 027: unidades y comparativas. Dos columnas nuevas, siempre al final:
--   v_historial.producto_tipo   tipo del producto ('liquido' | 'polvo' | ...; null si no hay producto)
--   v_flujo.peso_presentacion   presentaciones.litros_equiv de la orden (null sin presentación)
-- v_flujo no exponía litros_equiv, por eso la columna es nueva. Ambas vistas con security_invoker.

-- 1. v_flujo: definición de 017 (la última que la tocó) más peso_presentacion al final ---------------
create or replace view produccion.v_flujo with (security_invoker = true) as
with hoy as (
  select (date_trunc('day', now() at time zone 'America/Montevideo') at time zone 'America/Montevideo') as desde
),
restantes as (
  select f.id, greatest(0, f.litros - coalesce((
    select sum(v.cantidad * pe.litros_equiv)
    from produccion.envasados v
    join produccion.presentaciones pe on pe.id = v.presentacion_id
    where v.fabricacion_id = f.id and v.estado = 'finalizado'
  ), 0)) as litros_restantes
  from produccion.fabricaciones f
)
select
  'fabricacion'::text as entidad, f.id, f.estado,
  p.nombre as producto, p.color, t.codigo as tanque_codigo,
  null::text as presentacion, null::int as cantidad, f.litros, f.lote, null::text as descripcion,
  f.operaria_id as operaria_1, null::uuid as operaria_2,
  true as listo, f.inicio, te.min_efectivos, f.estado = 'fabricando' as corriendo, f.created_at,
  f.fin, null::uuid as fabricacion_id, r.litros_restantes, p.tipo as producto_tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fabricacion' and pa.entidad_id = f.id and pa.hasta is null) as operarias, null::text as etiqueta,
  ctl.control_intento, ctl.control_rechazo,
  null::text as lote_doc, null::uuid as granel_id, f.origen as origen,
  null::numeric as peso_presentacion
from produccion.fabricaciones f
join produccion.productos p on p.id = f.producto_id
join produccion.tanques t on t.id = f.tanque_id
join restantes r on r.id = f.id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fabricacion' and te.entidad_id = f.id
cross join lateral (
  select (count(*) + 1)::int as control_intento,
    case when f.estado in ('fabricando', 'pausada')
      and (select c2.resultado from produccion.controles c2 where c2.fabricacion_id = f.id order by c2.intento desc limit 1) = 'rechazado'
    then (select ev.datos->>'motivo' from produccion.eventos ev
          where ev.entidad = 'fabricacion' and ev.entidad_id = f.id and ev.accion = 'rechazar'
          order by ev.at desc, ev.id desc limit 1) end as control_rechazo
  from produccion.controles c where c.fabricacion_id = f.id
) ctl
where f.estado in ('cola', 'fabricando', 'pausada', 'en_control', 'para_envasar')
   or (f.estado = 'finalizada' and f.fin >= (select desde from hoy))
union all
select
  'envasado', v.id, v.estado,
  p.nombre, p.color, t.codigo,
  pe.nombre, v.cantidad, coalesce(f.litros, v.litros_granel), f.lote, v.descripcion,
  v.operaria_1, v.operaria_2,
  coalesce(f.estado = 'para_envasar', false), v.inicio, te.min_efectivos, v.estado = 'activo', v.created_at,
  v.fin, v.fabricacion_id, r.litros_restantes, p.tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'envasado' and pa.entidad_id = v.id and pa.hasta is null), (select e.nombre from produccion.etiquetas e where e.id = v.etiqueta_id),
  null::int, null::text,
  v.lote, coalesce(v.granel_id, f.producto_id), null::text, pe.litros_equiv
from produccion.envasados v
left join produccion.fabricaciones f on f.id = v.fabricacion_id
left join produccion.productos p on p.id = coalesce(f.producto_id, v.granel_id)
left join produccion.tanques t on t.id = f.tanque_id
join produccion.presentaciones pe on pe.id = v.presentacion_id
left join restantes r on r.id = f.id
left join produccion.v_tiempos_efectivos te on te.entidad = 'envasado' and te.entidad_id = v.id
where v.estado in ('cola', 'activo', 'pausado')
   or (v.estado = 'finalizado' and v.fin >= (select desde from hoy))
union all
select
  'fraccionado', x.id, x.estado,
  p.nombre, p.color, null::text,
  pe.nombre, x.cantidad, null::numeric, x.lote, x.descripcion,
  x.operaria_id, null::uuid,
  true, x.inicio, te.min_efectivos, x.estado = 'activo', x.created_at,
  x.fin, null::uuid, null::numeric, p.tipo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
    from produccion.participaciones pa join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.hasta is null), (select e.nombre from produccion.etiquetas e where e.id = x.etiqueta_id),
  null::int, null::text,
  x.lote, null::uuid, null::text, pe.litros_equiv
from produccion.fraccionados x
left join produccion.productos p on p.id = x.producto_id
left join produccion.presentaciones pe on pe.id = x.presentacion_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fraccionado' and te.entidad_id = x.id
where x.estado in ('cola', 'activo', 'pausado')
   or (x.estado = 'finalizado' and x.fin >= (select desde from hoy));

-- 2. v_historial: producto_tipo al final (parche sobre la definición vigente, como 026 3b) ------------
create function pg_temp.r027(p_def text, p_ancla text, p_nuevo text) returns text
language plpgsql as $$
declare n int;
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  n := (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla);
  if n <> 1 then
    raise exception '027: ancla encontrada % veces (se esperaba 1): %', n, p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end;
$$;

do $mig$
declare
  v_def text;
begin
  v_def := pg_get_viewdef('produccion.v_historial'::regclass);
  v_def := rtrim(v_def, E'; \n');
  v_def := pg_temp.r027(v_def, E'registro\n   FROM ((((produccion.fabricaciones f',
    E'registro,\n    p.tipo AS producto_tipo\n   FROM ((((produccion.fabricaciones f');
  v_def := pg_temp.r027(v_def, E'registro\n   FROM (((((((produccion.envasados v',
    E'registro,\n    p.tipo AS producto_tipo\n   FROM (((((((produccion.envasados v');
  v_def := pg_temp.r027(v_def, E'registro\n   FROM ((((produccion.fraccionados x',
    E'registro,\n    p.tipo AS producto_tipo\n   FROM ((((produccion.fraccionados x');
  execute 'create or replace view produccion.v_historial with (security_invoker = true) as ' || v_def;
end
$mig$;
drop function pg_temp.r027(text, text, text);
