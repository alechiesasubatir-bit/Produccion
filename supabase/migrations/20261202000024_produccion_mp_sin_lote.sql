-- ProdControl · 024 — materias primas sin lote (Agua desionizada, Agua de OSE).
-- Cuentan como completas solo con «pesado»: el lote no se pide. Los códigos viven en
-- produccion.mp_sin_lote (fijos, sin pantalla): sumar otro es un insert.
-- Secciones: 1. Tabla · 2. accion() (bloque 4b) · 3. v_tareas (mp_completas)

-- 1. Tabla -------------------------------------------------------------------
create table produccion.mp_sin_lote (
  codigo      text primary key,
  descripcion text not null
);
alter table produccion.mp_sin_lote enable row level security;
create policy mp_sin_lote_leer on produccion.mp_sin_lote for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_planta()));
grant select on produccion.mp_sin_lote to authenticated;

insert into produccion.mp_sin_lote (codigo, descripcion) values
  ('220215', 'Agua Desionizada ( Filtro OSMOSIS )');

-- 2. accion(): MP_INCOMPLETA no pide lote a las MP sin lote (siguen pidiendo «pesado») ------------
-- Parche por ancla sobre la definición vigente (020 + 022 + 023), como en 022/023.
do $mig$
declare
  v_def   text;
  v_ancla text := $a$where m.fabricacion_id = p_id and (nullif(trim(m.lote), '') is null or not m.pesado);$a$;
begin
  v_def := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb)'::regprocedure);
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '024: ancla de MP_INCOMPLETA no encontrada una sola vez';
  end if;
  execute replace(v_def, v_ancla, $b$where m.fabricacion_id = p_id
        and ((nullif(trim(m.lote), '') is null
              and not exists (select 1 from produccion.mp_sin_lote s where s.codigo = m.codigo))
             or not m.pesado);$b$);
end
$mig$;

-- 3. v_tareas (de 023): mp_completas con la misma regla ------------------------------------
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
         (count(*) filter (where (nullif(trim(m.lote), '') is not null
                                  or exists (select 1 from produccion.mp_sin_lote s where s.codigo = m.codigo))
                                 and m.pesado))::int as mp_completas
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
