-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Materias primas obligatorias también en fabricaciones a mano (038).
drop trigger _test_mp_de_prueba on produccion.fabricaciones;
insert into _tap (l) select plan(16);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- B1 fabricando (Laura) sin MP; B2 en control
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000038c2', 'T-38B', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, operaria_id, inicio) values
  ('00000000-0000-0000-0000-0000000038b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 500, 'L38-1', 'fabricando',
   '00000000-0000-0000-0000-0000000000e1', now()),
  ('00000000-0000-0000-0000-0000000038b2', '00000000-0000-0000-0000-0000000038c2', '00000000-0000-0000-0000-0000000000d1', 500, 'L38-2', 'en_control',
   null, now());

-- 1. sin MP no se finaliza
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000038b1', 'finalizar',
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'SIN_MP', 'sin materias primas no se finaliza');
insert into _tap (l) select is(produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', 'A1', 'Agua', 10)->>'codigo',
  'NO_AUTORIZADO', 'la tablet no agrega MP');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', 'A1', 'Agua', 10)->>'codigo',
  'NO_AUTORIZADO', 'la encargada no agrega MP');

-- 2. el panel agrega
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.agregar_mp('00000000-0000-0000-0000-0000000038b2', 'A1', 'Agua', 10)->>'codigo',
  'TRANSICION_INVALIDA', 'en control no se agregan MP');
insert into _tap (l) select is(produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', ' ', 'Agua', 10)->>'codigo',
  'DATOS_INVALIDOS', 'sin código: inválida');
insert into _tap (l) select is(produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', 'A1', 'Agua', 0)->>'codigo',
  'DATOS_INVALIDOS', 'cantidad 0: inválida');
insert into _tap (l) select is((produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', 'A1', 'Agua', 10)->>'ok')::boolean, true, 'el panel agrega una MP');
insert into _tap (l) select is((produccion.agregar_mp('00000000-0000-0000-0000-0000000038b1', 'B2', 'Esencia', 0.5)->>'ok')::boolean, true, 'y otra');
reset role;
insert into _tap (l) select is((select array_agg(codigo || ':' || orden order by orden) from produccion.fabricacion_mp where fabricacion_id = '00000000-0000-0000-0000-0000000038b1'),
  array['A1:1', 'B2:2'], 'en orden');
insert into _tap (l) select is((select count(*)::int from produccion.eventos where entidad_id = '00000000-0000-0000-0000-0000000038b1' and datos ? 'mp_agregada'),
  2, 'queda en el historial');

-- 3. incompletas: MP_INCOMPLETA; quitar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000038b1', 'finalizar',
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'MP_INCOMPLETA', 'con MP sin lote ni pesado: MP_INCOMPLETA');
reset role;
update produccion.fabricacion_mp set lote = 'LA', pesado = true where fabricacion_id = '00000000-0000-0000-0000-0000000038b1' and codigo = 'A1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.quitar_mp((select id from produccion.fabricacion_mp where codigo = 'A1' and fabricacion_id = '00000000-0000-0000-0000-0000000038b1'))->>'codigo',
  'NO_EDITABLE', 'una MP ya cargada no se quita');
insert into _tap (l) select is((produccion.quitar_mp((select id from produccion.fabricacion_mp where codigo = 'B2' and fabricacion_id = '00000000-0000-0000-0000-0000000038b1'))->>'ok')::boolean,
  true, 'la que no tiene lote ni pesado se quita');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000038b1', 'finalizar',
  '00000000-0000-0000-0000-0000000000e1')->>'estado'), 'en_control', 'con todas completas, finaliza');
reset role;

-- 4. quitar la única MP de una orden en curso: vuelve a SIN_MP (B2 se cancela para liberar el tanque)
update produccion.fabricaciones set estado = 'cancelada' where id = '00000000-0000-0000-0000-0000000038b2';
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, operaria_id, inicio) values
  ('00000000-0000-0000-0000-0000000038b3', '00000000-0000-0000-0000-0000000038c2', '00000000-0000-0000-0000-0000000000d1', 500, 'L38-3', 'fabricando',
   '00000000-0000-0000-0000-0000000000e1', now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.agregar_mp('00000000-0000-0000-0000-0000000038b3', 'C3', 'Color', 1);
insert into _tap (l) select is((produccion.quitar_mp((select id from produccion.fabricacion_mp where fabricacion_id = '00000000-0000-0000-0000-0000000038b3'))->>'ok')::boolean,
  true, 'se quita la única');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000038b3', 'finalizar',
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'SIN_MP', 'y otra vez no se finaliza');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
