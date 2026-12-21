-- Roles de planta (026): sección 1 rol de las operarias, usuario encargada (solo lectura), set_rol_usuario;
-- sección 2 accion() por rol (tablet = fabricantes en fabricación; encargada registra por las operarias).
-- Ejecutar: begin; + 026 + _fixtures.sql + este archivo.
insert into _tap (l) select plan(58);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into _tap (l) select has_column('produccion', 'operarias', 'rol', 'operarias.rol existe');
insert into _tap (l) select has_column('produccion', 'eventos', 'registra_empleado', 'eventos.registra_empleado existe');
insert into _tap (l) select throws_ok(
  $$insert into produccion.operarias (empleado_id, categoria, color_avatar, pin_hash, rol)
    values ('00000000-0000-0000-0000-0000000000e3', 'A', 'x', 'x', 'jefa')$$,
  '23514', null, 'rol inválido: check');

-- Vistas que recrea 026: siguen con security_invoker (create or replace view sin with(...) lo pierde).
-- v_nombres_operarias (019) es la única v_ sin security_invoker, a propósito: nombra a quien ya no está.
insert into _tap (l) select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'produccion'::regnamespace and c.relname in ('v_historial', 'v_operarias')
     and 'security_invoker=true' = any (c.reloptions)),
  array['v_historial', 'v_operarias'], 'v_historial y v_operarias siguen con security_invoker');
insert into _tap (l) select is(
  (select array_agg(c.relname::text order by c.relname) from pg_class c
   where c.relnamespace = 'produccion'::regnamespace and c.relkind = 'v' and c.relname like 'v\_%'
     and not ('security_invoker=true' = any (coalesce(c.reloptions, '{}')))),
  array['v_nombres_operarias'], 'toda vista v_ es security_invoker salvo v_nombres_operarias');

insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000000e6', 'Pía Alta', 'TEST-E6', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';

insert into _tap (l) select is(produccion.es_encargada(), true, 'U_ENC: es_encargada');
insert into _tap (l) select is(produccion.es_panel(), false, 'U_ENC: no es panel');
insert into _tap (l) select is(produccion.es_planta(), false, 'U_ENC: no es planta');
insert into _tap (l) select lives_ok($$select count(*) from produccion.v_flujo$$, 'U_ENC lee v_flujo');
insert into _tap (l) select is(
  (select rol from produccion.v_operarias where empleado_id = '00000000-0000-0000-0000-0000000000e4'),
  'encargada', 'v_operarias.rol de la encargada');
insert into _tap (l) select ok(
  (select count(*) from produccion.eventos) >= 0 and (select count(*) from produccion.pausa_general_ordenes) >= 0,
  'U_ENC lee eventos y pausa_general_ordenes');
insert into _tap (l) select throws_ok(
  $$select produccion.set_rol_usuario('00000000-0000-0000-0000-0000000000a3', 'planta')$$,
  '42501', 'NO_AUTORIZADO', 'U_ENC no cambia roles');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select lives_ok(
  $$select produccion.set_rol_usuario('00000000-0000-0000-0000-0000000000a3', 'encargada')$$, 'panel asigna encargada');
insert into _tap (l) select lives_ok(
  $$update produccion.operarias set rol = 'fabricante' where empleado_id = '00000000-0000-0000-0000-0000000000e2'$$,
  'panel edita operarias.rol');
insert into _tap (l) select lives_ok(
  $$insert into produccion.operarias (empleado_id, categoria, color_avatar, activo, rol)
    values ('00000000-0000-0000-0000-0000000000e6', 'B', '#16a34a', true, 'fabricante')$$,
  'panel da de alta una persona con rol (altaOperaria)');

reset role;
insert into _tap (l) select is(
  (select rol_produccion from public.perfiles where id = '00000000-0000-0000-0000-0000000000a3'),
  'encargada', 'el perfil quedó encargada');
insert into _tap (l) select is(
  (select rol from produccion.operarias where empleado_id = '00000000-0000-0000-0000-0000000000e6'),
  'fabricante', 'el alta guardó el rol elegido');
-- 2. accion() por rol --------------------------------------------------------------------------
-- Escenario (como postgres; la base es la real: una Pausa General real abierta se da por cerrada).
--   F_A …201 (T-TEST, cola) · F_B …202 (T-R2, cola) · F_C …203 (T-R3, cola) · F_D …204 (T-R4, para_envasar)
--   envasados de F_D: ENV1 …211 · ENV2 …212 · ENV3 …213 (cola) · consumible …221 de ENV1
--   fraccionados: FR1 …231 (cola) · FR2 …232 (activo, sin nadie) · FR3 …233 (pausado)
update produccion.pausas_generales set fin = now() where fin is null;
update produccion.operarias set rol = 'operaria' where empleado_id = '00000000-0000-0000-0000-0000000000e2';
insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000b2', 'T-R2', 2000, 2),
  ('00000000-0000-0000-0000-0000000000b3', 'T-R3', 2000, 3),
  ('00000000-0000-0000-0000-0000000000b4', 'T-R4', 2000, 4);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio) values
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 500, 'cola', null),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 500, 'cola', null),
  ('00000000-0000-0000-0000-000000000203', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000d1', 500, 'cola', null),
  ('00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now() - interval '5 hours');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000211', '00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-0000000000f1', 20, 'cola'),
  ('00000000-0000-0000-0000-000000000212', '00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-0000000000f1', 20, 'cola'),
  ('00000000-0000-0000-0000-000000000213', '00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-0000000000f1', 20, 'cola');
insert into produccion.consumibles (id, entidad, entidad_id, orden, codigo, descripcion, cantidad) values
  ('00000000-0000-0000-0000-000000000221', 'envasado', '00000000-0000-0000-0000-000000000211', 99, 'CONS-TEST', 'Tapa-test', 20);
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-000000000231', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'cola', null),
  ('00000000-0000-0000-0000-000000000232', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'activo', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-000000000233', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'pausado', now() - interval '1 hour');

insert into _tap (l) select ok(
  not has_function_privilege('anon', 'produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)', 'execute')
  and has_function_privilege('authenticated', 'produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)', 'execute'),
  'accion() con p_registra: execute para authenticated, no para anon');

-- La encargada no escribe envasados directo: fila válida, rechazada por RLS (42501)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select throws_ok(
  $$insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000204', '00000000-0000-0000-0000-0000000000f1', 20, 'cola')$$,
  '42501', null, 'U_ENC no escribe envasados directo');
reset role;

-- Tablet: solo fabricantes, solo fabricación
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000201', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'ok',
  'true', 'tablet: la fabricante inicia una fabricación');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000202', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'ok',
  'true', 'tablet: la fabricante inicia otra en paralelo');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000203', 'iniciar', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: una operaria no inicia fabricación');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000201', 'sumarse', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: una operaria no se suma a una fabricación');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: no inicia envasados');
insert into _tap (l) select is(
  produccion.cargar_consumible('00000000-0000-0000-0000-000000000221', 'L-1', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: no carga consumibles (son de envasado/fraccionado)');
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('envasado', '00000000-0000-0000-0000-000000000212', current_date + 30,
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: no pone vencimiento a un envasado');
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('fraccionado', '00000000-0000-0000-0000-000000000231', current_date + 30,
    '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'tablet: no pone vencimiento a un fraccionado');
insert into _tap (l) select is(
  produccion.set_vencimiento_orden('fabricacion', '00000000-0000-0000-0000-000000000203', current_date + 30,
    '00000000-0000-0000-0000-0000000000e1')->>'ok',
  'true', 'tablet: a una fabricación sí le pone vencimiento');

-- La fabricante pasa a operaria con dos fabricaciones en curso: termina lo suyo
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update produccion.operarias set rol = 'operaria' where empleado_id = '00000000-0000-0000-0000-0000000000e1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000201', 'pausar', '00000000-0000-0000-0000-0000000000e1', p_motivo => 'test')->>'ok',
  'true', 'ex fabricante: pausa su fabricación');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000202', 'finalizar', '00000000-0000-0000-0000-0000000000e1')->>'ok',
  'true', 'ex fabricante: finaliza su fabricación');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000203', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'ex fabricante: ya no inicia');
reset role;
update produccion.operarias set rol = 'fabricante' where empleado_id = '00000000-0000-0000-0000-0000000000e1';

-- Encargada: registra por las operarias, solo envasado/fraccionado
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'iniciar', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'NO_AUTORIZADO', 'encargada sin p_registra: NO_AUTORIZADO');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'iniciar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'NO_AUTORIZADO', 'encargada con p_registra que no es encargada: NO_AUTORIZADO');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'iniciar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'ok',
  'true', 'encargada inicia el envasado por la operaria');
insert into _tap (l) select is(
  (select registra_empleado from produccion.eventos
   where entidad_id = '00000000-0000-0000-0000-000000000211' and accion = 'iniciar'),
  '00000000-0000-0000-0000-0000000000e4'::uuid, 'el evento lleva registra_empleado = la encargada');
insert into _tap (l) select is(
  (select string_agg(empleado_id::text, ',') from produccion.participaciones
   where entidad = 'envasado' and entidad_id = '00000000-0000-0000-0000-000000000211' and hasta is null),
  '00000000-0000-0000-0000-0000000000e2', 'la participación queda a nombre de la operaria');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'sumarse', '00000000-0000-0000-0000-0000000000e5',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'ok',
  'true', 'encargada suma otra operaria');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'iniciar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'OPERARIA_OCUPADA', 'encargada: la operaria ya está en otro envasado');
insert into _tap (l) select is(
  produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000231', 'iniciar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'OPERARIA_OCUPADA', 'encargada: envasando no inicia un fraccionado');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'iniciar', '00000000-0000-0000-0000-0000000000e1',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'ROL_NO_PERMITIDO', 'encargada: una fabricante no envasa');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'cancelar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'ROL_NO_PERMITIDO', 'encargada no cancela');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-000000000201', 'reanudar', '00000000-0000-0000-0000-0000000000e1',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'ROL_NO_PERMITIDO', 'encargada no toca fabricaciones');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'pausar', null,
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'NO_AUTORIZADO', 'encargada sin operaria: NO_AUTORIZADO');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'finalizar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'CANTIDAD_REQUERIDA', 'encargada finaliza sin cantidades: CANTIDAD_REQUERIDA');
insert into _tap (l) select is(
  produccion.cargar_consumible('00000000-0000-0000-0000-000000000221', 'L-1', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'NO_AUTORIZADO', 'encargada carga consumible sin p_registra: NO_AUTORIZADO');
insert into _tap (l) select is(
  produccion.cargar_consumible('00000000-0000-0000-0000-000000000221', 'L-1', '00000000-0000-0000-0000-0000000000e2',
    '00000000-0000-0000-0000-0000000000e4')->>'ok',
  'true', 'encargada carga consumible con p_registra');
insert into _tap (l) select isnt(
  coalesce(produccion.pausa_general('[]')->>'codigo', 'ok'),
  'NO_AUTORIZADO', 'encargada puede hacer la pausa general');
insert into _tap (l) select isnt(
  coalesce(produccion.arranque_general('[]')->>'codigo', 'ok'),
  'NO_AUTORIZADO', 'encargada puede hacer el arranque general');

-- Panel: la regla de rol de envasado vale también; cierra ENV1 para liberar a las operarias
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000213', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'ROL_NO_PERMITIDO', 'panel: una fabricante no envasa');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000211', 'finalizar')->>'ok',
  'true', 'panel finaliza el envasado');

-- Pausa General abierta: bloquea a la encargada, no al panel
reset role;
insert into produccion.pausas_generales (iniciada_por) values ('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'iniciar', '00000000-0000-0000-0000-0000000000e2',
    p_registra => '00000000-0000-0000-0000-0000000000e4')->>'codigo',
  'PAUSA_GENERAL', 'encargada con Pausa General: PAUSA_GENERAL');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'iniciar', '00000000-0000-0000-0000-0000000000e5')->>'ok',
  'true', 'panel con Pausa General inicia con una operaria');
reset role;
insert into _tap (l) select is(
  (select count(*)::int from produccion.eventos
   where entidad_id in ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202',
                        '00000000-0000-0000-0000-000000000212')
     and registra_empleado is not null),
  0, 'tablet y panel no dejan registra_empleado');

-- Una sola orden entre envasados y fraccionados (panel; ENV2 activo con E5)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000231', 'iniciar', '00000000-0000-0000-0000-0000000000e5')->>'codigo',
  'OPERARIA_OCUPADA', 'envasando no inicia un fraccionado (panel)');
insert into _tap (l) select is(
  produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000231', 'iniciar', '00000000-0000-0000-0000-0000000000e2')->>'ok',
  'true', 'una operaria libre inicia el fraccionado');
select set_config('t.r', produccion.accion('fraccionado', '00000000-0000-0000-0000-000000000232', 'sumarse',
  '00000000-0000-0000-0000-0000000000e2')::text, true);
insert into _tap (l) select is(
  (current_setting('t.r')::jsonb->>'codigo') || ' / ' || (current_setting('t.r')::jsonb->>'detalle'),
  'OPERARIA_OCUPADA / Lavandina-test 5L-test', 'fraccionando no se suma a otro fraccionado (detalle = la otra orden)');
insert into _tap (l) select is(
  produccion.accion('envasado', '00000000-0000-0000-0000-000000000212', 'sumarse', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'OPERARIA_OCUPADA', 'fraccionando no se suma a un envasado');
reset role;
insert into produccion.pausa_general_ordenes (pausa_id, entidad, entidad_id, estaba, operarias)
select id, 'fraccionado', '00000000-0000-0000-0000-000000000233', 'pausada', '{}' from produccion.pausas_generales where fin is null;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.arranque_general('[{"entidad":"fraccionado","entidad_id":"00000000-0000-0000-0000-000000000233",
    "empleados":["00000000-0000-0000-0000-0000000000e2"]}]')->>'codigo',
  'OPERARIA_OCUPADA', 'arranque_general: fraccionando no arranca otro fraccionado');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
