-- Ejecutar: begin; + 062 + 063 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Alerta «Falta etiquetado» al finalizar la orden con el etiquetado pendiente (063).
insert into _tap (l) select plan(12);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L63', 'para_envasar', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000063e1', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000063e2', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000063e3', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000063e4', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, lote, estado) values
  ('00000000-0000-0000-0000-0000000063f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 8, 'LF63', 'cola');

create temp view _al as
  select entidad_id, entidad, texto from produccion.alertas where tipo = 'falta_etiquetado'
    and entidad_id::text like '00000000-0000-0000-0000-0000000063%';
grant select on _al to public;

-- 1. envasado finalizado con su etiquetado en cola
update produccion.envasados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063e1';
insert into _tap (l) select is((select count(*)::int || '|' || min(entidad) from _al where entidad_id = '00000000-0000-0000-0000-0000000063e1'),
  '1|envasado', 'envasado finalizado con etiquetado en cola: 1 alerta');
insert into _tap (l) select is((select texto from _al where entidad_id = '00000000-0000-0000-0000-0000000063e1'),
  'Lavandina-test 5L-test (lote L63): terminó y falta el etiquetado.', 'texto con producto, presentación y lote');

-- 2. con el etiquetado activo, y un fraccionado
update produccion.etiquetados set estado = 'activo', inicio = now() where origen_id = '00000000-0000-0000-0000-0000000063e2';
update produccion.envasados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063e2';
update produccion.fraccionados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063f1';
insert into _tap (l) select is((select string_agg(entidad, ',' order by entidad) from _al
  where entidad_id in ('00000000-0000-0000-0000-0000000063e2', '00000000-0000-0000-0000-0000000063f1')),
  'envasado,fraccionado', 'etiquetado activo y fraccionado: una alerta cada uno');

-- 3. etiquetado ya finalizado: sin alerta
update produccion.etiquetados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where origen_id = '00000000-0000-0000-0000-0000000063e3';
update produccion.envasados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063e3';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e3'), 0,
  'etiquetado ya terminado: sin alerta');

-- 4. terminar el etiquetado borra la alerta
update produccion.etiquetados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where origen_id = '00000000-0000-0000-0000-0000000063e1';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e1'), 0,
  'terminar el etiquetado borra la alerta');

-- 5. cancelarlo también
update produccion.etiquetados set estado = 'cancelado', fin = now() where origen_id = '00000000-0000-0000-0000-0000000063f1';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063f1'), 0,
  'cancelar el etiquetado borra la alerta');

-- 6. borrar la orden con alerta: la alerta se va
update produccion.envasados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063e4';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e4'), 1,
  'e4 finalizado tiene alerta antes de borrarlo');
delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000063e4';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e4'), 0,
  'borrar la orden borra su alerta');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000063e6', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000063e6';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e6'), 0,
  'borrar una orden en cola no deja alerta');

-- 7. volver a escribir el estado no duplica
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000063e5', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
update produccion.envasados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063e5';
update produccion.envasados set estado = 'finalizado' where id = '00000000-0000-0000-0000-0000000063e5';
update produccion.envasados set estado = 'pausado' where id = '00000000-0000-0000-0000-0000000063e5';
update produccion.envasados set estado = 'finalizado' where id = '00000000-0000-0000-0000-0000000063e5';
insert into _tap (l) select is((select count(*)::int from _al where entidad_id = '00000000-0000-0000-0000-0000000063e5'), 1,
  'finalizar de nuevo no duplica la alerta');
-- 8. fraccionado sin producto del catálogo: el texto usa su descripción
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, lote, descripcion, estado) values
  ('00000000-0000-0000-0000-0000000063f2', 'otro', null, '00000000-0000-0000-0000-0000000000f1', 8, 'LF2', 'Polvo X', 'cola');
update produccion.fraccionados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now() where id = '00000000-0000-0000-0000-0000000063f2';
insert into _tap (l) select is((select texto from _al where entidad_id = '00000000-0000-0000-0000-0000000063f2'),
  'Polvo X 5L-test (lote LF2): terminó y falta el etiquetado.', 'fraccionado sin producto: el texto usa la descripción');
insert into _tap (l) select ok(position('falta_etiquetado' in pg_get_functiondef('produccion._push_alerta()'::regprocedure)) > 0,
  'el push conoce falta_etiquetado');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
