-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- 072: pausar un envasado o un fraccionado pide la cantidad de cada operaria; su tramo se cierra con eso y se
-- abre otro (al reanudar siguen ahí). 0 u solo con motivo.
insert into _tap (l) select plan(12);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Escenario: las órdenes reales en marcha se dan por canceladas (se revierte con el rollback).
--   fraccionado R …721 (activo, E2) · envasado V …722 (activo, E5) sobre la fabricación F …720
update produccion.fabricaciones set estado = 'cancelada', fin = now() where estado in ('fabricando', 'pausada');
update produccion.envasados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.fraccionados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.etiquetados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-000000000720', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now(), now());
insert into produccion.fraccionados (id, tipo, producto_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000721', 'polvo', '00000000-0000-0000-0000-0000000000d1', 50, 'activo', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000722', '00000000-0000-0000-0000-000000000720', '00000000-0000-0000-0000-0000000000f1', 20, 'activo', now());
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('fraccionado', '00000000-0000-0000-0000-000000000721', '00000000-0000-0000-0000-0000000000e2'),
  ('envasado', '00000000-0000-0000-0000-000000000722', '00000000-0000-0000-0000-0000000000e5');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
-- envasado: sin cantidad no se pausa, ni desde el panel
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-000000000722', 'pausar')->>'codigo',
  'CANTIDAD_REQUERIDA', 'el panel no pausa un envasado sin cantidad');
select set_config('t.r', produccion.accion('envasado', '00000000-0000-0000-0000-000000000722', 'pausar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","cantidad":8,"unidad":"u"}]'::jsonb)::text, true);
reset role;
insert into _tap (l) select is((current_setting('t.r')::jsonb->>'ok')::boolean, true, 'con la cantidad, se pausa');
insert into _tap (l) select is((select estado from produccion.envasados where id = '00000000-0000-0000-0000-000000000722'),
  'pausado', 'el envasado queda pausado');
insert into _tap (l) select is((select cantidad::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000722' and hasta is not null), 8, 'su tramo se cierra con 8 u');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000722' and hasta is null
    and empleado_id = '00000000-0000-0000-0000-0000000000e5'), 1, 'y sigue en la orden con un tramo nuevo');
insert into _tap (l) select is((select (datos->'cantidades'->0->>'cantidad')::int from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-000000000722' and accion = 'pausar'), 8, 'el evento pausar lleva la cantidad');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-000000000722', 'reanudar')->>'ok',
  'true', 'reanuda sin elegir a nadie');
reset role;
insert into _tap (l) select is((select estado from produccion.envasados where id = '00000000-0000-0000-0000-000000000722'),
  'activo', 'vuelve a activo con su operaria');

-- fraccionado: 0 u solo con motivo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000721', 'pausar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":0,"unidad":"u"}]'::jsonb)->>'codigo',
  'CANTIDAD_REQUERIDA', '0 u sin motivo no pausa');
insert into _tap (l) select is(produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000721', 'pausar', null, null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":0,"unidad":"u"}]'::jsonb, null, 'Recién empezaba')->>'ok',
  'true', '0 u con motivo pausa');
reset role;
insert into _tap (l) select is((select motivo from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000721' and hasta is not null), 'Recién empezaba', 'el tramo guarda el motivo');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000721' and hasta is null), 1, 'la operaria sigue en el fraccionado');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
