-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- 078 junto con lo que ya existía: avisos de operaria libre (047), diferencia sin declarar (045) y accion().
insert into _tap (l) select plan(9);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- V1 y V2 activos con E2; V3 en cola, donde E2 está en espera
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000079f1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 2000, 'L79', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-0000000079e1', '00000000-0000-0000-0000-0000000079f1', '00000000-0000-0000-0000-0000000000f1', 60, 'activo', now()),
  ('00000000-0000-0000-0000-0000000079e2', '00000000-0000-0000-0000-0000000079f1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now()),
  ('00000000-0000-0000-0000-0000000079e3', '00000000-0000-0000-0000-0000000079f1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null);
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('envasado', '00000000-0000-0000-0000-0000000079e1', '00000000-0000-0000-0000-0000000000e2', now() - interval '2 hours'),
  ('envasado', '00000000-0000-0000-0000-0000000079e2', '00000000-0000-0000-0000-0000000000e5', now() - interval '2 hours');
insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000079e3', '00000000-0000-0000-0000-0000000000e2');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000079a1', '00000000-0000-0000-0000-0000000079c1', 'envasado', '00000000-0000-0000-0000-0000000079e1', 28)->>'ok', 'true', 'aporte de E2');
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000079e1', 32)->>'ok', 'true', 'y un pallet cerrado');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'operaria_libre' and entidad_id = '00000000-0000-0000-0000-0000000079e3'), 0, 'cargar no avisa que quedó libre');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.f', produccion.accion(p_entidad => 'envasado', p_id => '00000000-0000-0000-0000-0000000079e1', p_accion => 'finalizar',
  p_cantidades => '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":0,"unidad":"u"}]')::text, true);
insert into _tap (l) select is(current_setting('t.f')::jsonb->>'ok', 'true', 'finalizar con lo ya cargado: ' || current_setting('t.f'));
reset role;
insert into _tap (l) select is((select string_agg(unidades || ' Nº' || numero, ',' order by numero) from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000079e1'), '32 Nº1,28 Nº2', 'el abierto quedó cerrado con su número');
insert into _tap (l) select is((select sum(cantidad)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000079e1'), 60, 'lo declarado es lo de los pallets');

-- falta declarar: no finaliza y el pallet sigue abierto
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000079a2', '00000000-0000-0000-0000-0000000079c2', 'envasado', '00000000-0000-0000-0000-0000000079e2', 40)->>'ok', 'true', 'aporte de E5');
insert into _tap (l) select is(produccion.accion(p_entidad => 'envasado', p_id => '00000000-0000-0000-0000-0000000079e2', p_accion => 'finalizar',
  p_cantidades => '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","cantidad":0,"unidad":"u"}]')->>'codigo', 'DIFERENCIA_SIN_DECLARAR', 'con 40 de 100 no finaliza');
reset role;
insert into _tap (l) select is((select (pallet_id is null)::text from produccion.pallets_abiertos where id = '00000000-0000-0000-0000-0000000079c2'), 'true', 'y el pallet sigue abierto');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
