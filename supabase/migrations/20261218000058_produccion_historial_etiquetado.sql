-- ProdControl · 058 — v_historial con etiquetados y pausas.
-- 1) Suma las filas de produccion.etiquetados (entidad 'etiquetado'): producto/color/tanque/lote de la orden de
--    origen (mismo criterio que la fila del origen en este historial: envasado → lote de la fabricación y
--    lote_doc del envasado; fraccionado → su lote), presentación propia o la del origen, cantidad, litros nulos
--    (el etiquetado no mueve litros), participaciones, tiempos de v_tiempos_efectivos y la etiqueta.
-- 2) Columna nueva `pausas` para TODAS las filas: [{desde, hasta}] de cada 'pausar' hasta el próximo
--    'reanudar' | 'finalizar' | 'cancelar' de la misma entidad (hasta nulo si sigue pausada). Es la misma
--    ventana que usan los tramos de pausa de v_tiempos_efectivos.
-- Las columnas existentes quedan en el mismo orden; `pausas` va al final (create or replace view).

create or replace function produccion._pausas(p_entidad text, p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('desde', p.at, 'hasta', r.at) order by p.at), '[]'::jsonb)
  from produccion.eventos p
  left join lateral (
    select min(x.at) as at
    from produccion.eventos x
    where x.entidad = p.entidad and x.entidad_id = p.entidad_id
      and x.accion in ('reanudar', 'finalizar', 'cancelar') and x.at > p.at
  ) r on true
  where p.entidad = p_entidad and p.entidad_id = p_id and p.accion = 'pausar'
$$;
revoke execute on function produccion._pausas(text, uuid) from public, anon;
grant execute on function produccion._pausas(text, uuid) to authenticated;

create or replace view produccion.v_historial with (security_invoker = true) as
with nombres as (
  select o.empleado_id, f.nombre
  from produccion.operarias o
  join core.funcionarios f on f.id = o.empleado_id
)
select 'fabricacion'::text as entidad,
  f.id,
  f.estado,
  p.nombre as producto,
  p.color,
  t.codigo as tanque_codigo,
  null::text as presentacion,
  null::integer as cantidad,
  f.litros,
  null::numeric as litros_equiv,
  f.lote,
  null::text as descripcion,
  f.operaria_id as operaria_1,
  n1.nombre as operaria_1_nombre,
  null::uuid as operaria_2,
  null::text as operaria_2_nombre,
  f.inicio,
  coalesce(te.fin, f.fin) as fin,
  f.created_at,
  te.min_brutos,
  te.min_pausa,
  te.min_efectivos,
  (coalesce(te.fin, f.fin, f.inicio, f.created_at) at time zone 'America/Montevideo')::date as dia,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde, 'hasta', pa.hasta,
            'cantidad', pa.cantidad, 'unidad', pa.unidad, 'cantidad_corregida', pa.cantidad_corregida, 'motivo', pa.motivo,
            'minutos', round(produccion._minutos_participacion('fabricacion', f.id, pa.desde, pa.hasta), 1)) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fabricacion' and pa.entidad_id = f.id) as participaciones,
  null::text as etiqueta,
  (select coalesce(jsonb_agg(jsonb_build_object('intento', c.intento, 'resultado', c.resultado, 'ph', c.ph, 'densidad', c.densidad,
            'viscosidad', c.viscosidad, 'con_parametros', c.con_parametros, 'perfume_ok', c.perfume_ok,
            'perfume_comentario', c.perfume_comentario, 'visual_ok', c.visual_ok, 'visual_comentario', c.visual_comentario,
            'observaciones', c.observaciones, 'firmado_nombre', c.firmado_nombre, 'origen', c.origen, 'created_at', c.created_at)
            order by c.intento), '[]'::jsonb)
     from produccion.controles c
    where c.fabricacion_id = f.id) as controles,
  null::text as lote_doc,
  '[]'::jsonb as consumibles,
  f.origen,
  (select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
    where e.entidad = 'fabricacion' and e.entidad_id = f.id order by e.at limit 1) as registro,
  p.tipo as producto_tipo,
  f.documento_id,
  f.documento_bloque,
  (select fu.nombre from core.funcionarios fu where fu.id = f.tanque_limpio_por) as tanque_limpio_nombre,
  f.tanque_limpio_at,
  produccion._pausas('fabricacion', f.id) as pausas
from produccion.fabricaciones f
join produccion.productos p on p.id = f.producto_id
left join produccion.tanques t on t.id = f.tanque_id
left join nombres n1 on n1.empleado_id = f.operaria_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fabricacion' and te.entidad_id = f.id

union all

select 'envasado'::text,
  v.id,
  v.estado,
  p.nombre,
  p.color,
  t.codigo,
  pe.nombre,
  v.cantidad,
  v.cantidad::numeric * pe.litros_equiv,
  pe.litros_equiv,
  f.lote,
  v.descripcion,
  v.operaria_1,
  n1.nombre,
  v.operaria_2,
  n2.nombre,
  v.inicio,
  v.fin,
  v.created_at,
  te.min_brutos,
  te.min_pausa,
  te.min_efectivos,
  (coalesce(v.fin, v.inicio, v.created_at) at time zone 'America/Montevideo')::date,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde, 'hasta', pa.hasta,
            'cantidad', pa.cantidad, 'unidad', pa.unidad, 'cantidad_corregida', pa.cantidad_corregida, 'motivo', pa.motivo,
            'minutos', round(produccion._minutos_participacion('envasado', v.id, pa.desde, pa.hasta), 1)) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'envasado' and pa.entidad_id = v.id),
  (select e.nombre from produccion.etiquetas e where e.id = v.etiqueta_id),
  '[]'::jsonb,
  v.lote,
  (select coalesce(jsonb_agg(jsonb_build_object('codigo', c.codigo, 'descripcion', c.descripcion, 'cantidad', c.cantidad, 'lote', c.lote,
            'cargado_nombre', cu.nombre, 'cargado_at', c.cargado_at) order by c.orden), '[]'::jsonb)
     from produccion.consumibles c
     left join core.funcionarios cu on cu.id = c.cargado_por
    where c.entidad = 'envasado' and c.entidad_id = v.id),
  null::text,
  (select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
    where e.entidad = 'envasado' and e.entidad_id = v.id order by e.at limit 1),
  p.tipo,
  v.documento_id,
  v.documento_bloque,
  null::text,
  null::timestamptz,
  produccion._pausas('envasado', v.id)
from produccion.envasados v
left join produccion.fabricaciones f on f.id = v.fabricacion_id
left join produccion.productos p on p.id = coalesce(f.producto_id, v.granel_id)
left join produccion.tanques t on t.id = f.tanque_id
join produccion.presentaciones pe on pe.id = v.presentacion_id
left join nombres n1 on n1.empleado_id = v.operaria_1
left join nombres n2 on n2.empleado_id = v.operaria_2
left join produccion.v_tiempos_efectivos te on te.entidad = 'envasado' and te.entidad_id = v.id

union all

select 'fraccionado'::text,
  x.id,
  x.estado,
  coalesce(p.nombre, x.descripcion),
  p.color,
  null::text,
  pe.nombre,
  x.cantidad,
  x.cantidad::numeric * pe.litros_equiv,
  pe.litros_equiv,
  x.lote,
  x.descripcion,
  x.operaria_id,
  n1.nombre,
  null::uuid,
  null::text,
  x.inicio,
  x.fin,
  x.created_at,
  te.min_brutos,
  te.min_pausa,
  te.min_efectivos,
  (coalesce(x.fin, x.inicio, x.created_at) at time zone 'America/Montevideo')::date,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde, 'hasta', pa.hasta,
            'cantidad', pa.cantidad, 'unidad', pa.unidad, 'cantidad_corregida', pa.cantidad_corregida, 'motivo', pa.motivo,
            'minutos', round(produccion._minutos_participacion('fraccionado', x.id, pa.desde, pa.hasta), 1)) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'fraccionado' and pa.entidad_id = x.id),
  (select e.nombre from produccion.etiquetas e where e.id = x.etiqueta_id),
  '[]'::jsonb,
  x.lote,
  (select coalesce(jsonb_agg(jsonb_build_object('codigo', c.codigo, 'descripcion', c.descripcion, 'cantidad', c.cantidad, 'lote', c.lote,
            'cargado_nombre', cu.nombre, 'cargado_at', c.cargado_at) order by c.orden), '[]'::jsonb)
     from produccion.consumibles c
     left join core.funcionarios cu on cu.id = c.cargado_por
    where c.entidad = 'fraccionado' and c.entidad_id = x.id),
  null::text,
  (select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
    where e.entidad = 'fraccionado' and e.entidad_id = x.id order by e.at limit 1),
  p.tipo,
  x.documento_id,
  x.documento_bloque,
  null::text,
  null::timestamptz,
  produccion._pausas('fraccionado', x.id)
from produccion.fraccionados x
left join produccion.productos p on p.id = x.producto_id
left join produccion.presentaciones pe on pe.id = x.presentacion_id
left join nombres n1 on n1.empleado_id = x.operaria_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'fraccionado' and te.entidad_id = x.id

union all

select 'etiquetado'::text,
  g.id,
  g.estado,
  o.producto,
  o.color,
  o.tanque_codigo,
  coalesce(pe.nombre, o.presentacion),
  g.cantidad,
  null::numeric,
  null::numeric,
  o.lote,
  null::text,
  g.operaria_id,
  n1.nombre,
  null::uuid,
  null::text,
  g.inicio,
  g.fin,
  g.created_at,
  te.min_brutos,
  te.min_pausa,
  te.min_efectivos,
  (coalesce(g.fin, g.inicio, g.created_at) at time zone 'America/Montevideo')::date,
  (select coalesce(jsonb_agg(jsonb_build_object('empleado_id', pa.empleado_id, 'nombre', fu.nombre, 'desde', pa.desde, 'hasta', pa.hasta,
            'cantidad', pa.cantidad, 'unidad', pa.unidad, 'cantidad_corregida', pa.cantidad_corregida, 'motivo', pa.motivo,
            'minutos', round(produccion._minutos_participacion('etiquetado', g.id, pa.desde, pa.hasta), 1)) order by pa.desde), '[]'::jsonb)
     from produccion.participaciones pa
     join core.funcionarios fu on fu.id = pa.empleado_id
    where pa.entidad = 'etiquetado' and pa.entidad_id = g.id),
  et.nombre,
  '[]'::jsonb,
  o.lote_doc,
  '[]'::jsonb,
  null::text,
  (select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
    where e.entidad = 'etiquetado' and e.entidad_id = g.id order by e.at limit 1),
  o.producto_tipo,
  null::uuid,
  null::integer,
  null::text,
  null::timestamptz,
  produccion._pausas('etiquetado', g.id)
from produccion.etiquetados g
join produccion.etiquetas et on et.id = g.etiqueta_id
left join produccion.presentaciones pe on pe.id = g.presentacion_id
left join lateral (
  select p.nombre as producto, p.color, p.tipo as producto_tipo, t.codigo as tanque_codigo,
         ve.nombre as presentacion, f.lote, v.lote as lote_doc
  from produccion.envasados v
  left join produccion.fabricaciones f on f.id = v.fabricacion_id
  left join produccion.productos p on p.id = coalesce(f.producto_id, v.granel_id)
  left join produccion.tanques t on t.id = f.tanque_id
  left join produccion.presentaciones ve on ve.id = v.presentacion_id
  where g.origen_entidad = 'envasado' and v.id = g.origen_id
  union all
  select coalesce(p.nombre, x.descripcion), p.color, p.tipo, null::text,
         xe.nombre, x.lote, x.lote
  from produccion.fraccionados x
  left join produccion.productos p on p.id = x.producto_id
  left join produccion.presentaciones xe on xe.id = x.presentacion_id
  where g.origen_entidad = 'fraccionado' and x.id = g.origen_id
) o on true
left join nombres n1 on n1.empleado_id = g.operaria_id
left join produccion.v_tiempos_efectivos te on te.entidad = 'etiquetado' and te.entidad_id = g.id;
