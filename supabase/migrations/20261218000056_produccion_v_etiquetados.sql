-- ProdControl · 056 — vista v_etiquetados: el etiquetado como orden propia para el panel y la encargada.
-- Mismos campos de tiempos/operarias/asignadas que v_flujo y participaciones como v_historial.
-- producto/color/presentación/lote salen de la orden de origen (envasado: granel o fabricación; fraccionado: propio).
-- Filas: no canceladas; las finalizadas solo si terminaron hace menos de 2 días.

create view produccion.v_etiquetados with (security_invoker = true) as
select
  t.id,
  t.estado,
  t.origen_entidad,
  t.origen_id,
  e.nombre as etiqueta,
  o.producto,
  o.color,
  coalesce(pe.nombre, o.presentacion) as presentacion,
  o.lote,
  t.cantidad,
  coalesce((
    select sum(coalesce(pa.cantidad_corregida, pa.cantidad))
    from produccion.participaciones pa
    where pa.entidad = 'etiquetado' and pa.entidad_id = t.id and pa.hasta is not null
  ), 0)::numeric as hecho,
  t.inicio,
  t.fin,
  t.created_at,
  te.min_efectivos,
  t.estado = 'activo' as corriendo,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'etiquetado' and pa.entidad_id = t.id and pa.hasta is null) as operarias,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', a.empleado_id, 'nombre', fu.nombre, 'ocupada_en', produccion._ocupada_en(a.empleado_id)) order by a.created_at, a.empleado_id), '[]'::jsonb)
     from produccion.asignaciones a
     join core.funcionarios fu on fu.id = a.empleado_id
    where a.entidad = 'etiquetado' and a.entidad_id = t.id) as asignadas,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde, 'hasta', pa.hasta,
            'cantidad', pa.cantidad, 'unidad', pa.unidad, 'cantidad_corregida', pa.cantidad_corregida, 'motivo', pa.motivo,
            'minutos', round(produccion._minutos_participacion('etiquetado', t.id, pa.desde, pa.hasta), 1)) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'etiquetado' and pa.entidad_id = t.id) as participaciones
from produccion.etiquetados t
join produccion.etiquetas e on e.id = t.etiqueta_id
left join produccion.presentaciones pe on pe.id = t.presentacion_id
left join lateral (
  select p.nombre as producto, p.color, null::text as presentacion, coalesce(v.lote, f.lote) as lote
  from produccion.envasados v
  left join produccion.fabricaciones f on f.id = v.fabricacion_id
  left join produccion.productos p on p.id = coalesce(f.producto_id, v.granel_id)
  where t.origen_entidad = 'envasado' and v.id = t.origen_id
  union all
  select coalesce(p.nombre, x.descripcion), p.color, null::text, x.lote
  from produccion.fraccionados x
  left join produccion.productos p on p.id = x.producto_id
  where t.origen_entidad = 'fraccionado' and x.id = t.origen_id
) o on true
left join produccion.v_tiempos_efectivos te on te.entidad = 'etiquetado' and te.entidad_id = t.id
where t.estado in ('cola', 'activo', 'pausado')
   or (t.estado = 'finalizado' and t.fin >= now() - interval '2 days');

grant select on produccion.v_etiquetados to authenticated;
