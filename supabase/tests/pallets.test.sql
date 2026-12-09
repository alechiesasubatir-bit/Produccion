-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Pallets disponibles (039).
insert into _tap (l) select plan(25);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- B1 fabricación lista; V1 envasado activo (200 u), V2 en cola; X1 fraccionado activo
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000039b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L39', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-0000000039e1', '00000000-0000-0000-0000-0000000039b1', '00000000-0000-0000-0000-0000000000f1', 200, 'activo', now()),
  ('00000000-0000-0000-0000-0000000039e2', '00000000-0000-0000-0000-0000000039b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null);
insert into produccion.fraccionados (id, tipo, descripcion, producto_id, presentacion_id, cantidad, lote, estado, inicio) values
  ('00000000-0000-0000-0000-0000000039f1', 'fraccionado', 'Soda 900 g', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 50, 'LF39', 'activo', now());

-- 1. declarar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 120)->>'numero')::int, 1, 'el panel declara el pallet 1');
reset role;
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  'Pallet disponible: Lavandina-test 5L-test · lote L39 · 1 pallet (120 u).', 'alerta con el pallet pendiente');
update produccion.alertas set leida = true where tipo = 'pallet';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 120)->>'codigo', 'NO_AUTORIZADO', 'la encargada sin p_registra no declara');
insert into _tap (l) select is((produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 120, '00000000-0000-0000-0000-0000000000e4')->>'numero')::int,
  2, 'la encargada con p_registra declara el pallet 2');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 10)->>'codigo', 'NO_AUTORIZADO', 'la tablet de planta no declara');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e2', 10)->>'codigo', 'TRANSICION_INVALIDA', 'en cola no se declara');
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 0)->>'codigo', 'DATOS_INVALIDOS', '0 unidades: inválido');
insert into _tap (l) select is((select (r->>'suma')::int || '/' || (r->>'cantidad_orden') from (select produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 50) r) x),
  '290/200', 'pasarse de la orden se declara igual y devuelve suma y cantidad');
reset role;
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  'Pallet disponible: Lavandina-test 5L-test · lote L39 · 3 pallets (290 u).', 'una sola alerta con los 3 pendientes');
insert into _tap (l) select is((select leida from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  false, 'un pallet nuevo vuelve a avisar');
insert into _tap (l) select is((select array_agg(coalesce(declarado_empleado::text, 'panel') order by numero) from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  array['panel', '00000000-0000-0000-0000-0000000000e4', 'panel'], 'queda quién declaró');

-- 2. retirar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((produccion.retirar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 1),
  '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada retira el 1');
insert into _tap (l) select is(produccion.retirar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 1),
  '00000000-0000-0000-0000-0000000000e4')->>'codigo', 'SIN_CAMBIOS', 'retirarlo otra vez: SIN_CAMBIOS');
reset role;
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  'Pallet disponible: Lavandina-test 5L-test · lote L39 · 2 pallets (170 u).', 'la alerta baja a 2 pendientes');

-- 3. editar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2), 100)->>'codigo',
  'NO_AUTORIZADO', 'la encargada no edita unidades');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2), 100)->>'ok')::boolean,
  true, 'el panel edita las unidades');
reset role;
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  'Pallet disponible: Lavandina-test 5L-test · lote L39 · 2 pallets (150 u).', 'la alerta toma las unidades nuevas');
insert into _tap (l) select is((select datos->'pallet'->>'antes' || '>' || (datos->'pallet'->>'despues') from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000039e1' and datos ? 'pallet'), '120>100', 'queda en el historial');

-- 4. retirar los pendientes: sin alerta; editar un retirado no la recrea
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.retirar_pallet(id) from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and retirado_at is null;
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  0, 'sin pendientes, sin alerta');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 3), 40);
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  0, 'editar un retirado no recrea la alerta');

-- 5. fraccionado
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.declarar_pallet('fraccionado', '00000000-0000-0000-0000-0000000039f1', 30)->>'ok')::boolean, true, 'también en fraccionado');
reset role;
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'pallet' and entidad_id = '00000000-0000-0000-0000-0000000039f1'),
  'Pallet disponible: Soda 900 g · lote LF39 · 1 pallet (30 u).', 'con la descripción del fraccionado');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.pallets), 0, 'la tablet de planta no lee los pallets');
reset role;

-- revisión: declarar devuelve la hora del servidor (para la primera etiqueta) y en cancelado no se declara
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select ok((produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 5)->>'declarado_at') is not null, 'declarar devuelve declarado_at');
reset role;
update produccion.envasados set estado = 'cancelado' where id = '00000000-0000-0000-0000-0000000039e1';
set local role authenticated;
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 5)->>'codigo', 'TRANSICION_INVALIDA', 'cancelado: no se declara');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
