-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Fabricaciones en cola sin tanque y asignar_tanque (029).
insert into _tap (l) select plan(24);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000c2', 'T-TEST2', 500, 2),
  ('00000000-0000-0000-0000-0000000000c3', 'T-TEST3', 3000, 3);
-- T-TEST con otra fabricación en cola (desde la 061 no lo ocupa)
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800);

-- 1. fabricaciones en cola sin tanque (b1, b2) y un envasado ligado a b1 (b5)
insert into produccion.fabricaciones (id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 1000),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 400);
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1', 20);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select lives_ok(
  $q$insert into produccion.fabricaciones (producto_id, litros, lote) values ('00000000-0000-0000-0000-0000000000d1', 700, 'SIN-T-PANEL')$q$,
  'el panel crea una fabricación en cola sin tanque');
insert into _tap (l) select lives_ok(
  $q$insert into produccion.envasados (fabricacion_id, presentacion_id, cantidad)
     values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000f1', 10)$q$,
  'el panel liga un envasado a una fabricación sin tanque');
insert into _tap (l) select is(
  (produccion.crear_fabricacion_formula(
     jsonb_build_object('producto_id', '00000000-0000-0000-0000-0000000000d1', 'litros', 300, 'lote', 'LOTE-029-TEST', 'fecha_formula', '2026-12-01'),
     '[]'::jsonb)->>'ok')::boolean,
  true, 'crear_fabricacion_formula acepta tanque vacío');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000000b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'SIN_TANQUE', 'iniciar una fabricación sin tanque: SIN_TANQUE');
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000000b1' and tanque_codigo is null and estado = 'cola'),
  1, 'v_flujo muestra la fabricación sin tanque');
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_historial where id = '00000000-0000-0000-0000-0000000000b1' and tanque_codigo is null),
  1, 'v_historial muestra la fabricación sin tanque');

-- 2. la tablet no la ve
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_tareas where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b5')),
  0, 'la tablet no ve la fabricación sin tanque ni su envasado');
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3')->>'codigo',
  'NO_AUTORIZADO', 'la tablet no asigna tanques');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3')->>'codigo',
  'NO_AUTORIZADO', 'la encargada no asigna tanques (es del administrador)');

-- 3. asignar_tanque desde el panel
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2')->>'codigo',
  'CAPACIDAD_EXCEDIDA', '1000 L no entran en un tanque de 500 L');
insert into _tap (l) select is(
  (produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1')->>'ok')::boolean,
  true, 'un tanque con otra en cola también se asigna (061: la cola comparte tanque)');
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b9', '00000000-0000-0000-0000-0000000000c3')->>'codigo',
  'NO_ENCONTRADO', 'fabricación inexistente: NO_ENCONTRADO');
insert into _tap (l) select is(
  (produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3')->>'ok')::boolean,
  true, 'asigna un tanque libre con capacidad');
insert into _tap (l) select is(
  (select tanque_codigo from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000000b1'),
  'T-TEST3', 'v_flujo ya muestra el tanque');
insert into _tap (l) select is(
  (produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c3')->>'ok')::boolean,
  true, 'dos fabricaciones en cola comparten el tanque (061)');
reset role;
insert into _tap (l) select is(
  (select datos->'tanque'->>'despues' from produccion.eventos
   where entidad_id = '00000000-0000-0000-0000-0000000000b1' and accion = 'editar' and datos->'tanque'->>'antes' = 'T-TEST'),
  'T-TEST3', 'evento editar con el código del tanque asignado');
insert into _tap (l) select is(
  (select count(*)::int from produccion.eventos where entidad_id = '00000000-0000-0000-0000-0000000000b1' and accion = 'editar'),
  2, 'un evento por asignación (T-TEST y T-TEST3; el trigger genérico no duplica)');

-- 4. con tanque, la tablet la ve; sacarle el tanque la vuelve a ocultar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000000b1'),
  1, 'con tanque la tablet ve la fabricación');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  (produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', null)->>'ok')::boolean,
  true, 'el panel le puede sacar el tanque mientras está en cola');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000000b1'),
  0, 'sin tanque otra vez, la tablet deja de verla');

-- 5. con tanque se inicia; empezada, el tanque ya no se cambia
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000000b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'estado',
  'fabricando', 'con tanque, la operaria la inicia');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000000b1', null)->>'codigo',
  'TRANSICION_INVALIDA', 'empezada, el tanque no se cambia');
reset role;

-- 6. la base no admite una fabricación en marcha sin tanque
insert into _tap (l) select throws_ok(
  $q$update produccion.fabricaciones set tanque_id = null where id = '00000000-0000-0000-0000-0000000000b1'$q$,
  '23514', null, 'fabricando sin tanque viola el check');
insert into _tap (l) select lives_ok(
  $q$update produccion.fabricaciones set estado = 'cancelada' where id = '00000000-0000-0000-0000-0000000000b2'$q$,
  'una fabricación sin tanque se puede cancelar');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
