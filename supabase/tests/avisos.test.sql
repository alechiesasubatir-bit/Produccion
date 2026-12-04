-- Aviso sin_operaria / falta_envasado al instante e historial.registro (026, parte 3).
-- Ejecutar: begin; + 026 + _fixtures.sql + este archivo.
insert into _tap (l) select plan(23);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

update produccion.pausas_generales set fin = now() where fin is null;
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio) values
  ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now() - interval '5 hours');
-- el insert directo de arriba ya dispara el aviso de falta_envasado
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'falta_envasado' and entidad_id = '00000000-0000-0000-0000-000000000301')::int,
  1, 'fabricación nueva en para_envasar sin envasados: falta_envasado al instante');

insert into _tap (l) select has_function('produccion', '_avisos_asignacion', array['text', 'uuid'], '_avisos_asignacion existe');
insert into _tap (l) select has_column('produccion', 'v_historial', 'registro', 'v_historial.registro existe');
insert into _tap (l) select is(
  (select attnum from pg_attribute where attrelid = 'produccion.v_historial'::regclass and attname = 'registro')::int,
  (select attnum - 1 from pg_attribute where attrelid = 'produccion.v_historial'::regclass and attname = 'producto_tipo')::int,
  'registro va justo antes de producto_tipo (027) en v_historial');

-- 1. el panel crea un envasado en cola
-- el panel no inserta directo (usa RPC); el trigger corre igual con cualquier rol
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000311', '00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-0000000000f1', 20, 'cola');
insert into _tap (l) select is(
  (select texto from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000311'),
  'Envasado de Lavandina-test 5L-test (T-TEST) en cola: asigná operarias.', 'envasado en cola: alerta sin_operaria con el texto exacto');
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'falta_envasado' and entidad_id = '00000000-0000-0000-0000-000000000301')::int,
  0, 'al cargarse el envasado desaparece falta_envasado de su fabricación');

-- 2. la encargada lo inicia por Rosa
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000311')::int,
  1, 'la encargada lee alertas y ve la sin_operaria');
insert into _tap (l) select is(
  (produccion.accion('envasado', '00000000-0000-0000-0000-000000000311', 'iniciar',
    p_empleado_id => '00000000-0000-0000-0000-0000000000e2', p_registra => '00000000-0000-0000-0000-0000000000e4'))->>'ok',
  'true', 'la encargada inicia el envasado por Rosa');
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000311')::int,
  0, 'iniciado: la alerta sin_operaria ya no existe');
insert into _tap (l) select is(
  (select registro from produccion.v_historial where entidad = 'envasado' and id = '00000000-0000-0000-0000-000000000311'),
  'Marta Sol', 'v_historial.registro = quien registró (encargada)');
reset role;

-- 3. fraccionado en cola y cancelado por el panel
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000321', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'cola');
insert into _tap (l) select is(
  (select texto from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000321'),
  'Fraccionado de Lavandina-test 5L-test en cola: asigná operarias.', 'fraccionado en cola: alerta sin_operaria');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  (produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000321', 'cancelar'))->>'ok',
  'true', 'el panel cancela el fraccionado');
reset role;
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000321')::int,
  0, 'cancelado: no hay alerta sin_operaria');

-- 4. fabricación aprobada por el control: falta_envasado sin esperar al cron
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000000c2', 'T-AV2', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-000000000331', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 500, 'en_control', now(), now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.registrar_control('00000000-0000-0000-0000-000000000331', 7, 1.01, true, null, true, null, null, 'aprobado', '00000000-0000-0000-0000-0000000000e1');
reset role;
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'falta_envasado' and entidad_id = '00000000-0000-0000-0000-000000000331')::int,
  1, 'control aprobado: falta_envasado al instante');

-- 5. respaldo: revisar_alertas borra una sin_operaria que ya no corresponde
insert into produccion.alertas (tipo, entidad, entidad_id, texto)
values ('sin_operaria', 'envasado', '00000000-0000-0000-0000-000000000311', 'vieja');
select produccion.revisar_alertas();
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000311')::int,
  0, 'revisar_alertas barre la sin_operaria de un envasado que ya no está en cola');

-- 6. sin_operaria de un envasado: solo cuando su fabricación terminó (para_envasar)
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000000c3', 'T-AV3', 2000, 3);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio) values
  ('00000000-0000-0000-0000-000000000351', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d1', 800, 'fabricando', now() - interval '1 hour');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000361', '00000000-0000-0000-0000-000000000351', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361')::int,
  0, 'envasado en cola con la fabricación todavía fabricando: sin aviso');
select produccion.revisar_alertas();
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361')::int,
  0, 'el barrido tampoco lo avisa mientras se fabrica');
update produccion.fabricaciones set estado = 'para_envasar' where id = '00000000-0000-0000-0000-000000000351';
insert into _tap (l) select is(
  (select texto from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361'),
  'Envasado de Lavandina-test 5L-test (T-AV3) en cola: asigná operarias.', 'la fabricación pasa a para_envasar: aparece el aviso del envasado');

-- un update que no cambia el estado no borra y recrea la alerta (sigue leída, mismo id)
update produccion.alertas set leida = true where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361';
select set_config('t.alerta', (select id::text from produccion.alertas
  where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361'), true);
update produccion.envasados set estado = 'cola' where id = '00000000-0000-0000-0000-000000000361';
update produccion.fabricaciones set estado = 'para_envasar' where id = '00000000-0000-0000-0000-000000000351';
insert into _tap (l) select is(
  (select id::text || '/' || leida::text from produccion.alertas
   where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000361'),
  current_setting('t.alerta') || '/true', 'update sin cambio de estado: la alerta queda (mismo id, leída)');

-- granel sin fabricación: sin aviso; el barrido borra uno viejo; al asignarle el tanque, avisa
insert into produccion.envasados (id, fabricacion_id, granel_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000362', null, '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000362')::int,
  0, 'envasado de granel sin fabricación: sin aviso');
insert into produccion.alertas (tipo, entidad, entidad_id, texto)
values ('sin_operaria', 'envasado', '00000000-0000-0000-0000-000000000362', 'vieja');
select produccion.revisar_alertas();
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000362')::int,
  0, 'revisar_alertas borra la sin_operaria de un envasado sin fabricación terminada');
update produccion.envasados set fabricacion_id = '00000000-0000-0000-0000-000000000351'
where id = '00000000-0000-0000-0000-000000000362';
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000362')::int,
  1, 'al asignarle un tanque en para_envasar (sin cambiar el estado) aparece el aviso');

-- 7. con Pausa General abierta no se crean alertas nuevas
insert into produccion.pausas_generales (iniciada_por) values ('00000000-0000-0000-0000-0000000000a1');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000341', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'cola');
insert into _tap (l) select is(
  (select count(*) from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-000000000341')::int,
  0, 'Pausa General abierta: el trigger no crea sin_operaria');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
