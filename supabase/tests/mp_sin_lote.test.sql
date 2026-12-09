-- MP sin lote (024): el agua desionizada (220215) cuenta como completa solo con «pesado».
-- Ejecutar: begin; + _fixtures.sql + este archivo.
-- (038) este test cuenta sus propias MP: sin la MP de prueba de _fixtures
drop trigger _test_mp_de_prueba on produccion.fabricaciones;
insert into _tap (l) select plan(6);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Escenario (como postgres): tres fabricaciones fabricando con MP
--   f1 …1c1 (T-TEST2): agua sin lote y pesada + otra MP con lote y pesada → completa
--   f2 …1c2 (T-TEST3): agua sin lote y sin pesar → incompleta
--   f3 …1c3 (T-TEST4): MP común sin lote y pesada → incompleta
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000c2', 'T-TEST2', 2000, 2),
  ('00000000-0000-0000-0000-0000000000c3', 'T-TEST3', 2000, 3),
  ('00000000-0000-0000-0000-0000000000c4', 'T-TEST4', 2000, 4);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, vencimiento) values
  ('00000000-0000-0000-0000-0000000001c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 500, 'fabricando', now(), '2028-01-01'),
  ('00000000-0000-0000-0000-0000000001c2', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d1', 500, 'fabricando', now(), '2028-01-01'),
  ('00000000-0000-0000-0000-0000000001c3', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000d1', 500, 'fabricando', now(), '2028-01-01');
insert into produccion.fabricacion_mp (fabricacion_id, orden, codigo, descripcion, cantidad, lote, pesado) values
  ('00000000-0000-0000-0000-0000000001c1', 1, '220215', 'Agua Desionizada ( Filtro OSMOSIS )', 450, null, true),
  ('00000000-0000-0000-0000-0000000001c1', 2, 'MP-B', 'Perfume-test', 1, 'L-PERF', true),
  ('00000000-0000-0000-0000-0000000001c2', 1, '220215', 'Agua Desionizada ( Filtro OSMOSIS )', 450, null, false),
  ('00000000-0000-0000-0000-0000000001c3', 1, 'MP-C', 'Base-test', 450, '  ', true);

-- 1. v_tareas cuenta el agua pesada sin lote como completa
insert into _tap (l) select is(
  (select mp_completas || '/' || mp_total from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000001c1'),
  '2/2', 'v_tareas: el agua pesada sin lote cuenta como completa');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';

-- 2. la planta lee la lista de MP sin lote
insert into _tap (l) select is(
  (select count(*)::int from produccion.mp_sin_lote where codigo = '220215'), 1, 'la planta lee mp_sin_lote');

-- 3. finaliza con el agua sin lote
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001c1', 'finalizar',
    '00000000-0000-0000-0000-0000000000e1')->>'estado',
  'en_control', 'agua sin lote pero pesada: finaliza');

-- 4. el agua sin pesar sigue bloqueando
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001c2', 'finalizar',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'MP_INCOMPLETA', 'agua sin pesar: MP_INCOMPLETA');

-- 5. otra MP sin lote sigue bloqueando
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001c3', 'finalizar',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'MP_INCOMPLETA', 'MP común sin lote: MP_INCOMPLETA');

-- 6. la planta no escribe la lista
insert into _tap (l) select throws_ok(
  $$insert into produccion.mp_sin_lote (codigo, descripcion) values ('X', 'x')$$,
  '42501', null, 'la planta no agrega códigos a mp_sin_lote');

reset role;
insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
