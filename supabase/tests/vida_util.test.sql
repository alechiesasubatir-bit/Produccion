-- Vida útil por producto (023): fecha, set_vencimiento_orden, v_tareas y accion() al iniciar.
-- Ejecutar: begin; + _fixtures.sql + este archivo.
insert into _tap (l) select plan(35);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Escenario (como postgres)
--   productos Plazo-test …d5 (12 meses) · SinPlazo-test …d6 (sin plazo)
--   b1 T-TEST5 Plazo-test para_envasar con vencimiento 2028-01-01 · b2 T-TEST6 granel de stock sin fecha
--   b3 T-TEST7 Plazo-test en cola · b4 T-TEST8 SinPlazo-test en cola
--   v1 envasado sobre b1 · v2 envasado sobre b2
--   x1 fraccionado Plazo-test en cola · x2 activo con Rosa (e2) · x3 cancelado
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000c5', 'T-TEST5', 2000, 5),
  ('00000000-0000-0000-0000-0000000000c6', 'T-TEST6', 2000, 6),
  ('00000000-0000-0000-0000-0000000000c7', 'T-TEST7', 2000, 7),
  ('00000000-0000-0000-0000-0000000000c8', 'T-TEST8', 2000, 8),
  ('00000000-0000-0000-0000-0000000000c9', 'T-TEST9', 2000, 9);
insert into produccion.productos (id, nombre, color, tipo) values
  ('00000000-0000-0000-0000-0000000000d5', 'Plazo-test', '#0284c7', 'liquido'),
  ('00000000-0000-0000-0000-0000000000d6', 'SinPlazo-test', '#65a30d', 'liquido');
update produccion.productos set vida_util_meses = 12 where id = '00000000-0000-0000-0000-0000000000d5';
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, vencimiento, origen) values
  ('00000000-0000-0000-0000-0000000001b1', '00000000-0000-0000-0000-0000000000c5', '00000000-0000-0000-0000-0000000000d5', 1000, 'para_envasar', '2028-01-01', 'formula'),
  ('00000000-0000-0000-0000-0000000001b2', '00000000-0000-0000-0000-0000000000c6', '00000000-0000-0000-0000-0000000000d5', 1000, 'para_envasar', null, 'stock'),
  ('00000000-0000-0000-0000-0000000001b3', '00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-0000000000d5', 1000, 'cola', null, 'formula'),
  ('00000000-0000-0000-0000-0000000001b4', '00000000-0000-0000-0000-0000000000c8', '00000000-0000-0000-0000-0000000000d6', 1000, 'cola', null, 'formula');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000001b1', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000002a2', '00000000-0000-0000-0000-0000000001b2', '00000000-0000-0000-0000-0000000000f1', 10);
insert into produccion.fraccionados (id, tipo, producto_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000003a1', 'polvo', '00000000-0000-0000-0000-0000000000d5', 5, 'cola'),
  ('00000000-0000-0000-0000-0000000003a2', 'polvo', '00000000-0000-0000-0000-0000000000d5', 5, 'activo'),
  ('00000000-0000-0000-0000-0000000003a3', 'polvo', '00000000-0000-0000-0000-0000000000d5', 5, 'cancelado');
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('fraccionado', '00000000-0000-0000-0000-0000000003a2', '00000000-0000-0000-0000-0000000000e2'),
  ('fabricacion', '00000000-0000-0000-0000-0000000001b2', '00000000-0000-0000-0000-0000000000e2');

-- 1-4. fechas
insert into _tap (l) select is(produccion._vencimiento_desde('2026-12-02', 12), '2027-12-02'::date, '2/12/2026 + 12 meses');
insert into _tap (l) select is(produccion._vencimiento_desde('2027-01-31', 1), '2027-02-28'::date, 'fin de mes: 31/01 + 1 mes = 28/02');
insert into _tap (l) select is(produccion._vencimiento_desde('2028-02-29', 12), '2029-02-28'::date, '29/02 + 12 meses = 28/02');
insert into _tap (l) select is(produccion._hoy_uy(), (now() at time zone 'America/Montevideo')::date, 'hoy es el día de Montevideo');

-- 5-6. plazo entre 1 y 120
insert into _tap (l) select throws_ok(
  $q$update produccion.productos set vida_util_meses = 0 where id = '00000000-0000-0000-0000-0000000000d6'$q$, '23514', null, 'plazo 0 rechazado');
insert into _tap (l) select throws_ok(
  $q$update produccion.productos set vida_util_meses = 121 where id = '00000000-0000-0000-0000-0000000000d6'$q$, '23514', null, 'plazo 121 rechazado');

-- desde el panel: la tablet solo pone fecha a fabricaciones (026); envasado/fraccionado, el administrador
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 7-8. fraccionado: guarda y deja evento
-- (la llamada y la lectura en sentencias separadas: en la misma, la lectura ve el valor anterior)
select set_config('t.r', produccion.set_vencimiento_orden('fraccionado', '00000000-0000-0000-0000-0000000003a1',
  '2027-06-01', '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000003a1'),
  'true/2027-06-01', 'set_vencimiento_orden guarda en el fraccionado');
insert into _tap (l) select is(
  (select e.datos->'vencimiento'->>'despues' from produccion.eventos e
   where e.entidad = 'fraccionado' and e.entidad_id = '00000000-0000-0000-0000-0000000003a1' and e.accion = 'editar'),
  '2027-06-01', 'deja un único evento editar con la fecha');

-- 9-10. envasado: NO_EDITABLE si el tanque tiene fecha; si no, guarda en el envasado
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('envasado', '00000000-0000-0000-0000-0000000002a1', '2027-06-01',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'NO_EDITABLE', 'envasado con fecha del tanque: no se edita');
select set_config('t.r', produccion.set_vencimiento_orden('envasado', '00000000-0000-0000-0000-0000000002a2',
  '2027-07-01', '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.envasados where id = '00000000-0000-0000-0000-0000000002a2'),
  'true/2027-07-01', 'envasado de granel sin fecha: guarda en el envasado');

-- 11-13. errores (NO_PARTICIPA es de la tablet: una fabricación en la que trabaja otra)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('fabricacion', '00000000-0000-0000-0000-0000000001b2', '2027-06-01',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'NO_PARTICIPA', 'con otra operaria en la orden: NO_PARTICIPA');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('otra', '00000000-0000-0000-0000-0000000003a1', '2027-06-01',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'DATOS_INVALIDOS', 'entidad desconocida: DATOS_INVALIDOS');
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('fraccionado', '00000000-0000-0000-0000-0000000003a3', '2027-06-01',
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TRANSICION_INVALIDA', 'fraccionado cancelado: TRANSICION_INVALIDA');

-- 068: la encargada carga el vencimiento de un fraccionado (en cola o durante) firmando ella; solo fraccionados
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('fraccionado', '00000000-0000-0000-0000-0000000003a2', '2027-08-01')->>'codigo',
  'NO_AUTORIZADO', 'encargada sin p_registra: NO_AUTORIZADO');
select set_config('t.r', produccion.set_vencimiento_orden('fraccionado', '00000000-0000-0000-0000-0000000003a2', '2027-08-01',
  p_registra => '00000000-0000-0000-0000-0000000000e4')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000003a2'),
  'true/2027-08-01', 'la encargada firmando carga el vencimiento de un fraccionado activo');
insert into _tap (l) select is(
  (select e.registra_empleado::text from produccion.eventos e
   where e.entidad = 'fraccionado' and e.entidad_id = '00000000-0000-0000-0000-0000000003a2' and e.datos ? 'vencimiento'),
  '00000000-0000-0000-0000-0000000000e4', 'el evento queda a nombre de la encargada');
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('envasado', '00000000-0000-0000-0000-0000000002a2', '2027-08-01',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'ROL_NO_PERMITIDO', 'la encargada no carga vencimiento de un envasado');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 14-16. v_tareas: vencimiento efectivo y vida_util_meses
reset role;
update produccion.envasados set vencimiento = '2030-01-01' where id = '00000000-0000-0000-0000-0000000002a1';
insert into _tap (l) select is(
  (select vencimiento::text from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000002a2'),
  '2027-07-01', 'envasado sin fecha del tanque: muestra la suya');
insert into _tap (l) select is(
  (select vencimiento::text from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000002a1'),
  '2028-01-01', 'envasado con fecha del tanque: manda la del tanque');
insert into _tap (l) select is(
  (select string_agg(coalesce(vida_util_meses::text, 'null'), ',' order by id) from produccion.v_tareas
   where id in ('00000000-0000-0000-0000-0000000001b3', '00000000-0000-0000-0000-0000000001b4')),
  '12,null', 'v_tareas trae el plazo del producto');

-- PARTE 2: accion() al iniciar
--   b5 T-TEST9 Plazo-test en cola · b6 T-TEST10 granel de stock SinPlazo-test
--   v3 sobre b1 (tanque con fecha) · v4 sobre b2 (stock Plazo) · v5 sobre b6 · v7 sobre b2 sin operaria
--   x4 Plazo-test en cola · x5 sin producto, asignado a Laura
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000ca', 'T-TEST10', 2000, 10);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, vencimiento, origen) values
  ('00000000-0000-0000-0000-0000000001b5', '00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000d5', 1000, 'cola', null, 'formula'),
  ('00000000-0000-0000-0000-0000000001b6', '00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000d6', 1000, 'para_envasar', null, 'stock');
update produccion.fabricaciones set vencimiento = '2030-01-01' where id = '00000000-0000-0000-0000-0000000001b3';
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000002a3', '00000000-0000-0000-0000-0000000001b1', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000002a4', '00000000-0000-0000-0000-0000000001b2', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000002a5', '00000000-0000-0000-0000-0000000001b6', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000002a7', '00000000-0000-0000-0000-0000000001b2', '00000000-0000-0000-0000-0000000000f1', 10);
insert into produccion.fraccionados (id, tipo, producto_id, cantidad, estado, operaria_id) values
  ('00000000-0000-0000-0000-0000000003a4', 'polvo', '00000000-0000-0000-0000-0000000000d5', 5, 'cola', null),
  ('00000000-0000-0000-0000-0000000003a5', 'polvo', null, 5, 'cola', '00000000-0000-0000-0000-0000000000e1');
select set_config('t.esperada', produccion._vencimiento_desde(produccion._hoy_uy(), 12)::text, true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';

-- 17-18. fabricación con plazo y sin fecha: la fecha se pone sola, con un único evento automático
select set_config('t.r', produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001b5', 'iniciar',
  '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000001b5'),
  'true/' || current_setting('t.esperada'), 'fabricación con plazo: vencimiento = hoy + 12 meses');
insert into _tap (l) select is(
  (select string_agg((e.datos->>'auto') || '/' || (e.datos->>'meses') || '/' || (e.datos->'vencimiento'->>'despues'), ',')
   from produccion.eventos e
   where e.entidad = 'fabricacion' and e.entidad_id = '00000000-0000-0000-0000-0000000001b5' and e.accion = 'editar'),
  'true/12/' || current_setting('t.esperada'), 'un único evento editar automático con el plazo');

-- 19-20. fabricación con fecha cargada: se respeta y no hay evento automático
select set_config('t.r', produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001b3', 'iniciar',
  '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000001b3'),
  'true/2030-01-01', 'fecha ya cargada: el plazo no la pisa');
insert into _tap (l) select is(
  (select count(*)::int from produccion.eventos e
   where e.entidad = 'fabricacion' and e.entidad_id = '00000000-0000-0000-0000-0000000001b3' and e.accion = 'editar'
     and e.datos ? 'auto'),
  0, 'sin evento automático');

-- 21-22. sin fecha ni plazo: la tablet no inicia; el panel sí, sin fecha
select set_config('t.r', produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001b4', 'iniciar',
  '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'codigo') || '/' ||
  (select estado from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000001b4'),
  'VENCIMIENTO_FALTA/cola', 'fabricación sin plazo desde la tablet: VENCIMIENTO_FALTA');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000001b4', 'iniciar', '00000000-0000-0000-0000-0000000000e1')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  coalesce((select vencimiento::text from produccion.fabricaciones where id = '00000000-0000-0000-0000-0000000001b4'), 'null'),
  'true/null', 'el panel inicia sin fecha');

-- 23-25. envasado
-- envasado/fraccionado: los inicia la encargada por la operaria (026); se pausan para liberar a la operaria
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select set_config('t.r', produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a3', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  coalesce((select vencimiento::text from produccion.envasados where id = '00000000-0000-0000-0000-0000000002a3'), 'null') || '/' ||
  (select vencimiento::text from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000002a3'),
  'true/null/2028-01-01', 'envasado sobre tanque con fecha: hereda, no guarda la suya');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a3', 'pausar',
    '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')->>'ok',
  'true', 'se pausa el envasado a3 para liberar a la operaria');
select set_config('t.r', produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a4', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.envasados where id = '00000000-0000-0000-0000-0000000002a4'),
  'true/' || current_setting('t.esperada'), 'envasado de granel de stock con plazo: fecha calculada');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a5', 'iniciar',
    '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'VENCIMIENTO_FALTA', 'envasado de granel sin plazo desde la encargada: VENCIMIENTO_FALTA');

-- 26-28. fraccionado
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a4', 'pausar',
    '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')->>'ok',
  'true', 'se pausa el envasado a4 para liberar a la operaria');
select set_config('t.r', produccion.accion('fraccionado', '00000000-0000-0000-0000-0000000003a4', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  (select vencimiento::text from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000003a4'),
  'true/' || current_setting('t.esperada'), 'fraccionado con plazo: fecha calculada');
-- E2 y no E5: E5 sigue activa en el fraccionado 3a4 recién iniciado y daría OPERARIA_OCUPADA antes que VENCIMIENTO_FALTA
insert into _tap (l) select is(
  produccion.accion('fraccionado', '00000000-0000-0000-0000-0000000003a5', 'iniciar',
    '00000000-0000-0000-0000-0000000000e2', null, null, '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'VENCIMIENTO_FALTA', 'fraccionado sin producto desde la encargada: VENCIMIENTO_FALTA');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.accion('fraccionado', '00000000-0000-0000-0000-0000000003a5', 'iniciar')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'ok') || '/' ||
  coalesce((select vencimiento::text from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000003a5'), 'null'),
  'true/null', 'fraccionado sin producto desde el panel (con operaria asignada): inicia sin fecha');

-- 29. regresión 022 + reversión: envasado sin operaria desde el panel no inicia ni guarda la fecha
select set_config('t.r', produccion.accion('envasado', '00000000-0000-0000-0000-0000000002a7', 'iniciar')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'codigo') || '/' ||
  coalesce((select vencimiento::text from produccion.envasados where id = '00000000-0000-0000-0000-0000000002a7'), 'null'),
  'OPERARIA_REQUERIDA/null', 'sin operaria: OPERARIA_REQUERIDA y la fecha automática se revierte');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
