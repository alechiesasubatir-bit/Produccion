-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Pallets disponibles (039); sin seguimiento del retiro (041).
insert into _tap (l) select plan(33);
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

-- 075: cada orden con una sola operaria trabajando (el pallet va a ella sin preguntar)
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000039e1', '00000000-0000-0000-0000-0000000000e5'),
  ('fraccionado', '00000000-0000-0000-0000-0000000039f1', '00000000-0000-0000-0000-0000000000e2');

-- 1. declarar: queda retirado en el momento, sale el push y no queda alerta (041)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000039e1', 120)->>'numero')::int, 1, 'el panel declara el pallet 1');
reset role;
insert into _tap (l) select is((select (retirado_at is not null and retirado_por = declarado_por)::text from produccion.pallets
  where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 1), 'true', 'queda retirado al declararlo');
insert into _tap (l) select is((select convert_from(body, 'utf8')::jsonb->>'cuerpo' from net.http_request_queue where convert_from(body, 'utf8')::jsonb->>'titulo' = 'Pallet disponible' order by id desc limit 1),
  'Lavandina-test 5L-test · lote L39 · pallet Nº 1 (120 u).', 'sale el push «Pallet disponible»');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet'), 0, 'no queda alerta pendiente');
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
insert into _tap (l) select is((select count(*)::int from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and retirado_at is null),
  0, 'ninguno queda pendiente');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet'), 0, 'tampoco con varios pallets hay alerta');
insert into _tap (l) select is((select array_agg(coalesce(declarado_empleado::text, 'panel') || '/' || coalesce(retirado_empleado::text, 'panel') order by numero)
  from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  array['panel/panel', '00000000-0000-0000-0000-0000000000e4/00000000-0000-0000-0000-0000000000e4', 'panel/panel'], 'queda quién declaró (y retiró)');

-- 2. retirar uno ya retirado: SIN_CAMBIOS
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.retirar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 1),
  '00000000-0000-0000-0000-0000000000e4')->>'codigo', 'SIN_CAMBIOS', 'retirar uno ya retirado: SIN_CAMBIOS');

-- 3. editar: panel, o encargada firmando (067)
insert into _tap (l) select is(produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2), 100)->>'codigo',
  'NO_AUTORIZADO', 'la encargada sin p_registra no edita unidades');
insert into _tap (l) select is((produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2), 110,
  '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada firmando edita unidades');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2), 100)->>'ok')::boolean,
  true, 'el panel edita las unidades');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet'), 0, 'editar no crea alerta');
insert into _tap (l) select is((select array_agg(datos->'pallet'->>'antes' || '>' || (datos->'pallet'->>'despues') || '/' || coalesce(registra_empleado::text, 'panel') order by datos->'pallet'->>'despues' desc) from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000039e1' and datos ? 'pallet'),
  array['120>110/00000000-0000-0000-0000-0000000000e4', '110>100/panel'], 'queda en el historial con quién firmó');

-- 5. fraccionado
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.declarar_pallet('fraccionado', '00000000-0000-0000-0000-0000000039f1', 30)->>'ok')::boolean, true, 'también en fraccionado');
reset role;
insert into _tap (l) select is((select convert_from(body, 'utf8')::jsonb->>'cuerpo' from net.http_request_queue where convert_from(body, 'utf8')::jsonb->>'titulo' = 'Pallet disponible' order by id desc limit 1),
  'Soda 900 g · lote LF39 · pallet Nº 1 (30 u).', 'push con la descripción del fraccionado');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.pallets), 0, 'la tablet de planta no lee los pallets');
reset role;

-- 6. borrar (066, 067): panel o encargada firmando; queda en el historial y los demás conservan su número
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2))->>'codigo',
  'NO_AUTORIZADO', 'la encargada sin p_registra no borra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039f1' and numero = 1),
  '00000000-0000-0000-0000-0000000000e4')->>'codigo', 'NO_AUTORIZADO', 'la tablet de planta no borra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039f1' and numero = 1),
  '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada firmando borra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1' and numero = 2))->>'ok')::boolean,
  true, 'el panel borra el pallet 2');
insert into _tap (l) select is(produccion.borrar_pallet('00000000-0000-0000-0000-000000000000')->>'codigo', 'NO_ENCONTRADO', 'borrar uno que no existe: NO_ENCONTRADO');
reset role;
insert into _tap (l) select is((select array_agg(numero order by numero) from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000039e1'),
  array[1, 3], 'los demás conservan su número');
insert into _tap (l) select is((select (datos->'pallet'->>'numero') || ':' || (datos->'pallet'->>'antes') || '>' || coalesce(datos->'pallet'->>'despues', 'borrado') from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000039e1' and datos->'pallet' ? 'despues' and datos->'pallet'->'despues' = 'null'::jsonb),
  '2:100>borrado', 'el borrado queda en el historial');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'pallet'), 0, 'borrar no crea alerta');
insert into _tap (l) select is((select registra_empleado::text from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000039f1' and datos->'pallet'->'despues' = 'null'::jsonb),
  '00000000-0000-0000-0000-0000000000e4', 'el borrado de la encargada queda a su nombre');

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
