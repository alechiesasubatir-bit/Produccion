-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Salir con 0 y motivo (070): la operaria que no llegó a hacer nada sale de un envasado con 0 u y el motivo.
insert into _tap (l) select plan(7);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- V …701 envasado pausado con Rosa (E2) e Inés (E5); W …702 activo con Rosa sola
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-000000000700', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-000000000700', '00000000-0000-0000-0000-0000000000f1', 40, 'pausado', now()),
  ('00000000-0000-0000-0000-000000000702', '00000000-0000-0000-0000-000000000700', '00000000-0000-0000-0000-0000000000f1', 40, 'activo', now());
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-0000000000e2'),
  ('envasado', '00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-0000000000e5'),
  ('envasado', '00000000-0000-0000-0000-000000000702', '00000000-0000-0000-0000-0000000000e1');

-- la encargada saca a Inés (E5) por ella
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-000000000701', 'salir', '00000000-0000-0000-0000-0000000000e5', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","cantidad":0,"unidad":"u"}]'::jsonb, '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'CANTIDAD_REQUERIDA', '0 sin motivo: CANTIDAD_REQUERIDA');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-000000000701', 'salir', '00000000-0000-0000-0000-0000000000e5', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","cantidad":0,"unidad":"u"}]'::jsonb, '00000000-0000-0000-0000-0000000000e4',
  'No llegó a hacer nada')->>'ok')::boolean, true, '0 con motivo: sale');
reset role;
insert into _tap (l) select is((select cantidad::int || '/' || motivo || '/' || (hasta is not null)::text from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000701' and empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  '0/No llegó a hacer nada/true', 'queda con 0 u y el motivo');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-000000000701' and hasta is null), 1, 'Rosa sigue en el envasado');
insert into _tap (l) select is((select datos->>'motivo' from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-000000000701' and accion = 'salir'), 'No llegó a hacer nada', 'el evento lleva el motivo');

-- finalizar sigue pidiendo más de 0, aunque venga motivo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-000000000702', 'finalizar', '00000000-0000-0000-0000-0000000000e1', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e1","cantidad":0,"unidad":"u"}]'::jsonb, null, 'nada')->>'codigo',
  'CANTIDAD_REQUERIDA', 'finalizar con 0: CANTIDAD_REQUERIDA');
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-000000000702', 'salir', '00000000-0000-0000-0000-0000000000e1', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e1","cantidad":-1,"unidad":"u"}]'::jsonb, null, 'nada')->>'codigo',
  'CANTIDAD_REQUERIDA', 'negativa: CANTIDAD_REQUERIDA');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
