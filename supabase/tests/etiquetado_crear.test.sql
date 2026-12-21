-- Ejecutar: begin; + 053 + 054 + 055 (+ 062 si aún no está aplicada) + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- El etiquetado se crea con el renglón del envasado/fraccionado y sigue a su orden (055).
insert into _tap (l) select plan(12);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000055b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L55', 'para_envasar', now() - interval '2 hours', now());

-- 1. envasado con etiqueta y 120 u
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000055e1', '00000000-0000-0000-0000-0000000055b1', '00000000-0000-0000-0000-0000000000f1', 120,
   '00000000-0000-0000-0000-0000000000e7', 'cola');
insert into _tap (l) select is((select count(*)::int || '|' || min(estado) || '|' || min(cantidad) || '|' || min(presentacion_id::text) || '|' || min(etiqueta_id::text)
  from produccion.etiquetados where origen_entidad = 'envasado' and origen_id = '00000000-0000-0000-0000-0000000055e1'),
  '1|cola|120|00000000-0000-0000-0000-0000000000f1|00000000-0000-0000-0000-0000000000e7', 'envasado con etiqueta: 1 etiquetado en cola, 120 u');

-- 2. sin etiqueta
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000055e2', '00000000-0000-0000-0000-0000000055b1', '00000000-0000-0000-0000-0000000000f1', 50, 'cola');
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055e2'),
  1, 'envasado sin etiqueta: también tiene etiquetado (062)');

-- 3. fraccionado con etiqueta
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000055f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 8,
   '00000000-0000-0000-0000-0000000000e7', 'cola');
insert into _tap (l) select is((select count(*)::int || '|' || min(cantidad) from produccion.etiquetados
  where origen_entidad = 'fraccionado' and origen_id = '00000000-0000-0000-0000-0000000055f1'), '1|8', 'fraccionado con etiqueta: 1 etiquetado');

-- 4. por la RPC del panel
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
create temp table _r as select produccion.crear_envasado_documento(jsonb_build_object(
  'fabricacion_id', '00000000-0000-0000-0000-0000000055b1', 'granel_id', '00000000-0000-0000-0000-0000000000d1',
  'presentacion_id', '00000000-0000-0000-0000-0000000000f1', 'cantidad', 30,
  'etiqueta_id', '00000000-0000-0000-0000-0000000000e7')) as j;
grant all on _r to public;
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r), true, 'crear_envasado_documento ok');
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados where origen_id = (select (j->>'id')::uuid from _r)),
  1, 'la RPC con etiqueta deja 1 etiquetado');

-- 5. ajuste de cantidad
update produccion.envasados set cantidad = 150 where id = '00000000-0000-0000-0000-0000000055e1';
insert into _tap (l) select is((select cantidad from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055e1'),
  150, 'cantidad 150 con etiquetado en cola: se ajusta');
update produccion.etiquetados set estado = 'activo' where origen_id = '00000000-0000-0000-0000-0000000055e1';
update produccion.envasados set cantidad = 200 where id = '00000000-0000-0000-0000-0000000055e1';
insert into _tap (l) select is((select cantidad from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055e1'),
  150, 'con el etiquetado activo la cantidad no cambia');

-- 6. cancelación
update produccion.envasados set estado = 'cancelado', fin = now() where id = '00000000-0000-0000-0000-0000000055e1';
insert into _tap (l) select is((select estado from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055e1'),
  'activo', 'envasado cancelado: el etiquetado activo sigue activo');
update produccion.fraccionados set estado = 'cancelado', fin = now() where id = '00000000-0000-0000-0000-0000000055f1';
insert into _tap (l) select is((select estado || '|' || (fin is not null) from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055f1'),
  'cancelado|true', 'fraccionado cancelado: el etiquetado en cola se cancela con fin');
insert into _tap (l) select is((select count(*)::int from produccion.eventos where entidad = 'etiquetado' and accion = 'cancelar'
  and entidad_id = (select id from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000055f1')), 1, 'queda el evento cancelar');
update produccion.envasados set estado = 'cancelado', fin = now() where id = '00000000-0000-0000-0000-0000000055e2';
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados where estado = 'cancelado'
  and origen_id::text like '00000000-0000-0000-0000-000000005%'), 2, 'cancelar el renglón sin etiqueta cancela también su etiquetado (062)');
insert into _tap (l) select has_trigger('produccion', 'envasados', 'etiquetado_sigue_orden', 'trigger de seguimiento en envasados');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
