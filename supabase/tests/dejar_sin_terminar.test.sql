-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i). Requiere 032 y 033.
-- «Dejar sin terminar» (033): la última sale declarando, la orden queda pausada sin nadie y con aviso.
insert into _tap (l) select plan(14);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000005e6', 'Eva Rey', 'TEST-E6', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');
insert into produccion.operarias (empleado_id, categoria, color_avatar, pin_hash, rol) values
  ('00000000-0000-0000-0000-0000000005e6', 'A', '#0d9488', extensions.crypt('1234', extensions.gen_salt('bf')), 'fabricante');
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000005c2', 'T-TEST2', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000005b2', '00000000-0000-0000-0000-0000000005c2', '00000000-0000-0000-0000-0000000000d1', 500, 'para_envasar', now() - interval '2 hours', now() - interval '1 hour');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000005e5', '00000000-0000-0000-0000-0000000005b2', '00000000-0000-0000-0000-0000000000f1', 100);

-- 1. fabricación: la única fabricante la deja a medias desde la tablet
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000005b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000005b1', 'salir', '00000000-0000-0000-0000-0000000000e1', null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000000e1","cantidad":300,"unidad":"L"}]')->>'ok')::boolean,
  true, 'la última puede salir declarando lo que fabricó');
insert into _tap (l) select is(
  (select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000005b1'),
  'pausada', 'la fabricación queda pausada');
insert into _tap (l) select is(
  (select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000005b1' and hasta is null),
  0, 'sin nadie');
insert into _tap (l) select is(
  (select datos->>'deja' from produccion.eventos where entidad_id = '00000000-0000-0000-0000-0000000005b1' and accion = 'pausar'),
  'true', 'queda el evento pausar (el tiempo efectivo se corta ahí)');
reset role;
insert into _tap (l) select ok(
  (select texto like 'Fabricación de Lavandina-test T-TEST quedó sin terminar%' from produccion.alertas
   where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-0000000005b1'),
  'aviso «quedó sin terminar»');
select produccion.revisar_alertas();
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-0000000005b1'),
  1, 'el cron no borra el aviso mientras siga sin nadie');

-- 2. otra fabricante la retoma desde la tablet: se suma y reanuda
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000005b1', 'sumarse', '00000000-0000-0000-0000-0000000005e6')->>'ok')::boolean,
  true, 'otra fabricante se suma');
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'sin_operaria' and entidad_id = '00000000-0000-0000-0000-0000000005b1'),
  0, 'y se va el aviso');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000005b1', 'reanudar', '00000000-0000-0000-0000-0000000005e6')->>'ok')::boolean,
  true, 'y la reanuda');

-- 3. envasado: la encargada/panel saca a la última; reanudar sin persona no se puede
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.accion('envasado', '00000000-0000-0000-0000-0000000005e5', 'iniciar', '00000000-0000-0000-0000-0000000000e2');
insert into _tap (l) select is(
  (produccion.accion('envasado', '00000000-0000-0000-0000-0000000005e5', 'salir', '00000000-0000-0000-0000-0000000000e2', null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":40,"unidad":"u"}]')->>'ok')::boolean,
  true, 'la última operaria del envasado sale declarando 40 u');
insert into _tap (l) select is(
  (select estado from produccion.envasados where id = '00000000-0000-0000-0000-0000000005e5'),
  'pausado', 'el envasado queda pausado');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000005e5', 'reanudar')->>'codigo',
  'OPERARIA_REQUERIDA', 'sin nadie, el panel no lo reanuda sin elegir quién');
insert into _tap (l) select is(
  (produccion.accion('envasado', '00000000-0000-0000-0000-0000000005e5', 'reanudar', '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean,
  true, 'eligiendo a otra operaria, lo reanuda');
insert into _tap (l) select is(
  (select array_agg(empleado_id::text order by desde) from produccion.participaciones
   where entidad_id = '00000000-0000-0000-0000-0000000005e5' and hasta is null),
  array['00000000-0000-0000-0000-0000000000e5'], 'y ella queda trabajando en el envasado');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
