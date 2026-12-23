-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Pausa General (073): en una orden ya pausada, quien entró en su última pausa (072) sale sin cantidad.
insert into _tap (l) select plan(6);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Escenario: la pausa general real (si hay) se cierra y las órdenes reales se dan por canceladas (rollback).
--   envasado V1 …731 pausado con cantidad hace 1 h (072): E5 con tramo abierto desde la pausa
--   envasado V2 …732 pausado hace 1 h sin declarar (antes de 072): E2 con tramo abierto desde hace 2 h
update produccion.pausas_generales set fin = now() where fin is null;
update produccion.fabricaciones set estado = 'cancelada', fin = now() where estado in ('fabricando', 'pausada');
update produccion.envasados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.fraccionados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
update produccion.etiquetados set estado = 'cancelado', fin = now() where estado in ('activo', 'pausado');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-000000000730', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now() - interval '3 hours', now() - interval '3 hours');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000731', '00000000-0000-0000-0000-000000000730', '00000000-0000-0000-0000-0000000000f1', 20, 'pausado', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-000000000732', '00000000-0000-0000-0000-000000000730', '00000000-0000-0000-0000-0000000000f1', 20, 'pausado', now() - interval '2 hours');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad) values
  ('envasado', '00000000-0000-0000-0000-000000000731', '00000000-0000-0000-0000-0000000000e5', now() - interval '2 hours', now() - interval '1 hour', 40, 'u');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('envasado', '00000000-0000-0000-0000-000000000731', '00000000-0000-0000-0000-0000000000e5', now() - interval '1 hour'),
  ('envasado', '00000000-0000-0000-0000-000000000732', '00000000-0000-0000-0000-0000000000e2', now() - interval '2 hours');
insert into produccion.eventos (entidad, entidad_id, accion, at, datos) values
  ('envasado', '00000000-0000-0000-0000-000000000731', 'pausar', now() - interval '1 hour', '{"cantidades":[]}'),
  ('envasado', '00000000-0000-0000-0000-000000000732', 'pausar', now() - interval '1 hour', '{}');
select set_config('t.cant', jsonb_build_array(jsonb_build_object('entidad', 'envasado',
  'entidad_id', '00000000-0000-0000-0000-000000000732', 'empleado_id', '00000000-0000-0000-0000-0000000000e2',
  'cantidad', 8, 'unidad', 'u'))::text, true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r0', produccion.pausa_general('[]'::jsonb)::text, true);
select set_config('t.r', produccion.pausa_general(current_setting('t.cant')::jsonb)::text, true);
reset role;
insert into _tap (l) select is(current_setting('t.r0')::jsonb->>'codigo', 'CANTIDAD_REQUERIDA',
  'quien estaba desde antes de la pausa sigue declarando');
insert into _tap (l) select is(current_setting('t.r0')::jsonb->>'detalle' like '%' || (select nombre from core.funcionarios
  where id = '00000000-0000-0000-0000-0000000000e2') || '%', true, 'el faltante es la operaria vieja, no la que ya declaró');
insert into _tap (l) select is((current_setting('t.r')::jsonb->>'ok')::boolean, true, 'sin la cantidad de quien ya declaró, la pausa se hace');
insert into _tap (l) select is((select coalesce(cantidad::text, 'null') || '/' || (hasta is not null)::text from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000731' and desde = now() - interval '1 hour'), 'null/true',
  'quien ya declaró sale sin cantidad');
insert into _tap (l) select is((select datos->>'ya_pausada' from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-000000000731' and accion = 'salir'), 'true', 'el evento salir dice ya_pausada');
insert into _tap (l) select is((select cantidad::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000732'), 8, 'la operaria vieja guarda su cantidad');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
