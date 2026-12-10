-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Qué se declara y en qué unidad (032): envasado/fraccionado en u; la fabricante que sale, L/kg.
insert into _tap (l) select plan(11);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- otra fabricante (E6) para sumarse y dejar la fabricación a medias
insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000004e6', 'Eva Rey', 'TEST-E6', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');
insert into produccion.operarias (empleado_id, categoria, color_avatar, pin_hash, rol) values
  ('00000000-0000-0000-0000-0000000004e6', 'A', '#0d9488', extensions.crypt('1234', extensions.gen_salt('bf')), 'fabricante');
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000004c2', 'T-TEST2', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000004b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000004b2', '00000000-0000-0000-0000-0000000004c2', '00000000-0000-0000-0000-0000000000d1', 500, 'para_envasar', now() - interval '2 hours', now() - interval '1 hour');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000004e5', '00000000-0000-0000-0000-0000000004b2', '00000000-0000-0000-0000-0000000000f1', 100);

-- 1. fabricación: la que se va declara L/kg; al finalizar no se declara
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1');
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'sumarse', '00000000-0000-0000-0000-0000000004e6');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'salir', '00000000-0000-0000-0000-0000000004e6')->>'codigo',
  'CANTIDAD_REQUERIDA', 'la fabricante que sale tiene que declarar cuánto fabricó');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'salir', '00000000-0000-0000-0000-0000000004e6', null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000004e6","cantidad":120,"unidad":"u"}]')->>'codigo',
  'CANTIDAD_REQUERIDA', 'una fabricación no se declara en unidades');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'salir', '00000000-0000-0000-0000-0000000004e6', null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000004e6","cantidad":120,"unidad":"L"}]')->>'ok')::boolean,
  true, 'sale declarando 120 L');
insert into _tap (l) select is(
  (select cantidad || ' ' || unidad from produccion.participaciones
   where entidad_id = '00000000-0000-0000-0000-0000000004b1' and empleado_id = '00000000-0000-0000-0000-0000000004e6'),
  '120 L', 'queda en su tramo');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000004b1', 'finalizar', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'finalizar la fabricación no pide cantidades');
insert into _tap (l) select is(
  (select cantidad::text from produccion.participaciones
   where entidad_id = '00000000-0000-0000-0000-0000000004b1' and empleado_id = '00000000-0000-0000-0000-0000000000e1'),
  null::text, 'la que finaliza no declara');

-- 2. envasado: en unidades
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.accion('envasado', '00000000-0000-0000-0000-0000000004e5', 'iniciar', '00000000-0000-0000-0000-0000000000e2');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000004e5', 'finalizar', null, null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":500,"unidad":"L"}]')->>'codigo',
  'CANTIDAD_REQUERIDA', 'un envasado ya no se declara en litros');
insert into _tap (l) select is(
  (produccion.accion('envasado', '00000000-0000-0000-0000-0000000004e5', 'finalizar', null, null,
    '[{"empleado_id":"00000000-0000-0000-0000-0000000000e2","cantidad":100,"unidad":"u"}]')->>'ok')::boolean,
  true, 'se declara en unidades');
insert into _tap (l) select is(
  (select cantidad || ' ' || unidad from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000004e5'),
  '100 u', 'queda en u');

-- 3. corregir: sin unidad, un envasado se corrige en u; la unidad u es válida
insert into _tap (l) select is(
  (produccion.corregir_cantidad((select id from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000004e5'), 96)->>'ok')::boolean,
  true, 'el panel corrige la cantidad');
insert into _tap (l) select is(
  (select cantidad_corregida || ' ' || unidad from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000004e5'),
  '96 u', 'la corrección queda en u');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
