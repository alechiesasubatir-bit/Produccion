-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Liberación por personas habilitadas con firma (037).
insert into _tap (l) select plan(44);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- B1 y B2 en control; B3 en control (para cancelar)
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000037c2', 'T-37B', 2000, 2),
  ('00000000-0000-0000-0000-0000000037c3', 'T-37C', 2000, 3);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000037b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L37-1', 'en_control', now() - interval '2 hours', now()),
  ('00000000-0000-0000-0000-0000000037b2', '00000000-0000-0000-0000-0000000037c2', '00000000-0000-0000-0000-0000000000d1', 1000, 'L37-2', 'en_control', now() - interval '2 hours', now()),
  ('00000000-0000-0000-0000-0000000037b3', '00000000-0000-0000-0000-0000000037c3', '00000000-0000-0000-0000-0000000000d1', 1000, 'L37-3', 'fabricando', now() - interval '2 hours', null);

-- 1. la fabricante envía los parámetros desde la tablet
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b1', 7, 1.02, true, null, true, null, null, 800, true,
  '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean, true, 'la fabricante envía los parámetros');
insert into _tap (l) select is((produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b1', 7.5, 1.03, true, null, true, null, 'reenvío', 800, true,
  '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean, true, 'puede reenviarlos');
insert into _tap (l) select is(produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b1', 7, 1, true, null, true, null, null, null, true,
  '00000000-0000-0000-0000-0000000000e2')->>'codigo', 'ROL_NO_PERMITIDO', 'una operaria (no fabricante) no envía');
insert into _tap (l) select is(produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b3', 7, 1, true, null, true, null, null, null, true,
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'TRANSICION_INVALIDA', 'fuera de control no se envía');
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b1', 7, 1, true, null, true, null, null, 'aprobado',
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'ROL_NO_PERMITIDO', 'la tablet de planta ya no aprueba');
insert into _tap (l) select is((select count(*)::int from produccion.firmas), 0, 'la planta no lee las firmas (RLS)');
reset role;
insert into _tap (l) select is((select ph from produccion.parametros_enviados where fabricacion_id = '00000000-0000-0000-0000-0000000037b1'),
  7.5::numeric, 'una sola fila, con lo reenviado');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b1'),
  1, 'una sola alerta «liberar»');
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b1'),
  'Lavandina-test · lote L37-1 · tanque T-TEST: parámetros cargados, falta la firma de liberación.', 'texto de la alerta');

-- 2. el panel sin firma no aprueba; con firma, sí
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b1', 7.5, 1.03, true, null, true, null, null, 'aprobado')->>'codigo',
  'SIN_FIRMA', 'el panel sin firma no aprueba');
insert into _tap (l) select is(produccion.guardar_firma(null, null, 'X', 'x.png')->>'codigo', 'DATOS_INVALIDOS', 'firma sin persona: inválida');
insert into _tap (l) select is(produccion.guardar_firma('00000000-0000-0000-0000-0000000000a2', null, 'Tablet', 'x.png')->>'codigo', 'DATOS_INVALIDOS',
  'el usuario de la tablet de planta no puede tener firma');
insert into _tap (l) select is((produccion.guardar_firma('00000000-0000-0000-0000-0000000000a1', null, 'Ana Admin', '00000000-0000-0000-0000-0000000000a1/1.png')->>'ok')::boolean,
  true, 'el panel carga la firma de un administrador');
insert into _tap (l) select is((produccion.guardar_firma(null, '00000000-0000-0000-0000-0000000000e4', 'Marta Sol', '00000000-0000-0000-0000-0000000000e4/1.png')->>'ok')::boolean,
  true, 'y la de una encargada');
-- 051: sin fecha de vencimiento no se aprueba; se carga en la misma liberación
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b1', 7.5, 1.03, true, null, true, null, null, 'aprobado')->>'codigo',
  'VENCIMIENTO_FALTA', 'sin vencimiento no se aprueba');
insert into _tap (l) select is((select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000037b1'), 'en_control', 'sigue en control');
insert into _tap (l) select is((produccion.registrar_control('00000000-0000-0000-0000-0000000037b1', 7.5, 1.03, true, null, true, null, null, 'aprobado',
  null, null, true, null, '2028-12-31')->>'ok')::boolean,
  true, 'con firma y vencimiento, el panel aprueba');
reset role;
insert into _tap (l) select is((select vencimiento from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000037b1'), '2028-12-31'::date,
  'guarda el vencimiento cargado al liberar');
insert into _tap (l) select is((select datos->'vencimiento'->>'despues' from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-0000000037b1' and accion = 'editar' and datos ? 'vencimiento'), '2028-12-31', 'y queda en el recorrido');
insert into _tap (l) select is((select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000037b1'), 'para_envasar', 'queda para envasar');
insert into _tap (l) select is((select firma_archivo || ' / ' || firmado_nombre from produccion.controles where fabricacion_id = '00000000-0000-0000-0000-0000000037b1'),
  '00000000-0000-0000-0000-0000000000a1/1.png / Ana Admin', 'el control guarda la firma y el nombre');
insert into _tap (l) select is((select count(*)::int from produccion.parametros_enviados where fabricacion_id = '00000000-0000-0000-0000-0000000037b1')
  + (select count(*)::int from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b1'), 0,
  'se borran los parámetros enviados y la alerta');

-- 3. la encargada: sin p_registra no; con su firma rechaza
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b2', 7, 1, true, null, true, null, 'muy espeso', 'rechazado')->>'codigo',
  'NO_AUTORIZADO', 'la encargada sin p_registra no firma');
insert into _tap (l) select is(produccion.guardar_firma(null, '00000000-0000-0000-0000-0000000000e4', 'Marta', 'y.png')->>'codigo', 'NO_AUTORIZADO',
  'la encargada no carga firmas');
insert into _tap (l) select is((produccion.registrar_control('00000000-0000-0000-0000-0000000037b2', 7, 1, true, null, true, null, 'muy espeso', 'rechazado',
  null, null, true, '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada con firma rechaza');
reset role;
insert into _tap (l) select is((select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000037b2'), 'fabricando', 'vuelve a fabricarse');
insert into _tap (l) select is((select firmado_empleado::text from produccion.controles where fabricacion_id = '00000000-0000-0000-0000-0000000037b2'),
  '00000000-0000-0000-0000-0000000000e4', 'firma la encargada');

-- 4. si sale de control por otro camino, se limpia
update produccion.fabricaciones set estado = 'en_control' where id = '00000000-0000-0000-0000-0000000037b3';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b3', 7, 1, true, null, true, null, null, null, true, '00000000-0000-0000-0000-0000000000e1');
reset role;
update produccion.fabricaciones set estado = 'cancelada' where id = '00000000-0000-0000-0000-0000000037b3';
insert into _tap (l) select is((select count(*)::int from produccion.parametros_enviados where fabricacion_id = '00000000-0000-0000-0000-0000000037b3')
  + (select count(*)::int from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b3'), 0,
  'cancelada en control: se limpia');

-- 5. seguridad (revisión): bucket, quitar firma, encargada sin firma, reenvío que vuelve a avisar
insert into storage.objects (bucket_id, name) values ('firmas', '00000000-0000-0000-0000-0000000000a1/1.png');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from storage.objects where bucket_id = 'firmas'), 0, 'la planta no ve las imágenes de firma');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from storage.objects where bucket_id = 'firmas'
  and name = '00000000-0000-0000-0000-0000000000a1/1.png'), 1, 'la encargada sí las ve');
insert into _tap (l) select throws_ok($$insert into storage.objects (bucket_id, name) values ('firmas', 'x/2.png')$$, '42501', null,
  'la encargada no sube firmas');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from storage.objects where bucket_id = 'firmas'), 0, 'un usuario sin rol no ve las firmas');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select lives_ok($$insert into storage.objects (bucket_id, name) values ('firmas', '00000000-0000-0000-0000-0000000000a1/3.png')$$,
  'el panel sube firmas');
reset role;
insert into _tap (l) select is((select file_size_limit::int || ' ' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'firmas'),
  '1048576 image/jpeg,image/png', 'el bucket limita tamaño y tipo');

-- quitar la firma: ya no libera
update produccion.fabricaciones set estado = 'en_control' where id = '00000000-0000-0000-0000-0000000037b2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.quitar_firma((select id from produccion.firmas where perfil_id = '00000000-0000-0000-0000-0000000000a1'));
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b2', 7, 1, true, null, true, null, null, 'aprobado')->>'codigo',
  'SIN_FIRMA', 'con la firma quitada no libera');
-- encargada elegida sin firma propia (E5 es operaria: se la pasa a encargada sin firma)
reset role;
update produccion.operarias set rol = 'encargada' where empleado_id = '00000000-0000-0000-0000-0000000000e5';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.registrar_control('00000000-0000-0000-0000-0000000037b2', 7, 1, true, null, true, null, null, 'aprobado',
  null, null, true, '00000000-0000-0000-0000-0000000000e5')->>'codigo', 'SIN_FIRMA', 'una encargada sin firma no libera');
-- reenvío: la alerta vuelve a quedar sin leer
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b2', 7, 1, true, null, true, null, null, null, true, '00000000-0000-0000-0000-0000000000e1');
reset role;
update produccion.alertas set leida = true where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.enviar_parametros('00000000-0000-0000-0000-0000000037b2', 7.1, 1, true, null, true, null, null, null, true, '00000000-0000-0000-0000-0000000000e1');
reset role;
insert into _tap (l) select is((select leida from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000037b2'),
  false, 'el reenvío vuelve a avisar');

-- 040: desde el panel o la encargada (sin firma) también se envían los parámetros a firma
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000040c1', 'T-40A', 2000, 4);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000040b1', '00000000-0000-0000-0000-0000000040c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L40-1', 'en_control', now() - interval '2 hours', now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.enviar_parametros('00000000-0000-0000-0000-0000000040b1', 6.5, 1.01, true, null, true, null, null, null, true,
  null)->>'ok')::boolean, true, 'el panel envía los parámetros a firma');
insert into _tap (l) select is(produccion.enviar_parametros('00000000-0000-0000-0000-0000000040b1', 6.5, 1, true, null, true, null, null, null, true,
  '00000000-0000-0000-0000-0000000000e2')->>'codigo', 'ROL_NO_PERMITIDO', 'el panel no lo pone a nombre de una operaria');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((produccion.enviar_parametros('00000000-0000-0000-0000-0000000040b1', 6.6, 1.01, true, null, true, null, null, null, true,
  '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean, true, 'la encargada envía los parámetros a firma');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
insert into _tap (l) select is(produccion.enviar_parametros('00000000-0000-0000-0000-0000000040b1', 6.5, 1, true, null, true, null, null, null, true,
  null)->>'codigo', 'ROL_NO_PERMITIDO', 'un usuario sin rol no envía');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.enviar_parametros('00000000-0000-0000-0000-0000000040b1', 6.5, 1, true, null, true, null, null, null, true,
  null)->>'codigo', 'OPERARIA_INACTIVA', 'la tablet de planta sigue necesitando la fabricante');
reset role;
insert into _tap (l) select is((select ph from produccion.parametros_enviados where fabricacion_id = '00000000-0000-0000-0000-0000000040b1'),
  6.6::numeric, 'quedan guardados los últimos parámetros');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'liberar' and entidad_id = '00000000-0000-0000-0000-0000000040b1'),
  1, 'y avisa «Falta firma de liberación»');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
