-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Pausa General (069): un fraccionado se pausa sin declarar cantidad (p_sin_cantidad); solo fraccionados.
insert into _tap (l) select plan(7);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Escenario: las órdenes reales en marcha se dan por canceladas (se revierte con el rollback).
--   fraccionado R …691 (activo, E2) · envasado V …692 (activo, E5) sobre la fabricación F …690
update produccion.fabricaciones set estado = 'cancelada', fin = now() where estado in ('fabricando', 'pausada');
update produccion.envasados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.fraccionados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.etiquetados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-000000000690', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now(), now());
insert into produccion.fraccionados (id, tipo, producto_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000691', 'polvo', '00000000-0000-0000-0000-0000000000d1', 50, 'activo', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000692', '00000000-0000-0000-0000-000000000690', '00000000-0000-0000-0000-0000000000f1', 20, 'activo', now());
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('fraccionado', '00000000-0000-0000-0000-000000000691', '00000000-0000-0000-0000-0000000000e2'),
  ('envasado', '00000000-0000-0000-0000-000000000692', '00000000-0000-0000-0000-0000000000e5');
select set_config('t.cant', jsonb_build_array(jsonb_build_object('entidad', 'envasado',
  'entidad_id', '00000000-0000-0000-0000-000000000692', 'empleado_id', '00000000-0000-0000-0000-0000000000e5',
  'cantidad', 8, 'unidad', 'u'))::text, true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.pausa_general(current_setting('t.cant')::jsonb)->>'codigo',
  'CANTIDAD_REQUERIDA', 'sin tilde, el fraccionado sigue pidiendo cantidad');
insert into _tap (l) select is(produccion.pausa_general('[]'::jsonb, array['00000000-0000-0000-0000-000000000692']::uuid[])->>'codigo',
  'CANTIDAD_REQUERIDA', 'un envasado en p_sin_cantidad igual pide la suya');
select set_config('t.r', produccion.pausa_general(current_setting('t.cant')::jsonb,
  array['00000000-0000-0000-0000-000000000691']::uuid[])::text, true);
reset role;
insert into _tap (l) select is((current_setting('t.r')::jsonb->>'ok')::boolean, true, 'con el fraccionado tildado, la pausa se hace');
insert into _tap (l) select is((select estado from produccion.fraccionados where id = '00000000-0000-0000-0000-000000000691'),
  'pausado', 'el fraccionado queda pausado');
insert into _tap (l) select is((select coalesce(cantidad::text, 'null') || '/' || (hasta is not null)::text from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000691'), 'null/true', 'su operaria sale sin cantidad');
insert into _tap (l) select is((select datos->>'sin_cantidad' from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-000000000691' and accion = 'salir'), 'true', 'el evento salir dice sin_cantidad');
insert into _tap (l) select is((select cantidad::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000692'), 8, 'el envasado guarda su cantidad');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
