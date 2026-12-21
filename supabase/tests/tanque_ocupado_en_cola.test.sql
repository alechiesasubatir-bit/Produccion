-- Ejecutar: begin; + la migración 061 (mientras no esté aplicada) + _fixtures.sql + este archivo.
-- Fabricaciones en cola con el tanque ocupado y la alerta tanque_libre (061).
insert into _tap (l) select plan(35);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000061c2', 'T-TEST2', 3000, 2);
-- A ocupa T-TEST (fabricando); B y C esperan en cola en el mismo tanque; D en cola sin tanque
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, operaria_id) values
  ('00000000-0000-0000-0000-0000000061a0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1',
   1000, 'L-A', 'fabricando', now(), '00000000-0000-0000-0000-0000000000e1');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, created_at) values
  ('00000000-0000-0000-0000-0000000061b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800, 'L-B', now() - interval '3 minutes'),
  ('00000000-0000-0000-0000-0000000061c0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 700, 'L-C', now() - interval '2 minutes'),
  ('00000000-0000-0000-0000-0000000061d0', null, '00000000-0000-0000-0000-0000000000d1', 600, 'L-D', now() - interval '1 minute');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. varias en cola comparten el tanque ocupado (alta directa, fórmula y asignar_tanque)
insert into _tap (l) select lives_ok(
  $q$insert into produccion.fabricaciones (tanque_id, producto_id, litros, lote) values
     ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 300, 'L-F')$q$,
  'en cola en un tanque ocupado (alta del panel)');
insert into _tap (l) select is(
  (select count(*)::int from produccion.fabricaciones where tanque_id = '00000000-0000-0000-0000-0000000000c1' and estado = 'cola'),
  3, 'tres en cola comparten el tanque');
insert into _tap (l) select is(
  (produccion.crear_fabricacion_formula(
     jsonb_build_object('tanque_id', '00000000-0000-0000-0000-0000000000c1', 'producto_id', '00000000-0000-0000-0000-0000000000d1',
                        'litros', 500, 'lote', 'L-E-061', 'fecha_formula', '2026-12-01'), '[]'::jsonb)->>'ok')::boolean,
  true, 'crear_fabricacion_formula acepta un tanque ocupado');
select set_config('t.e', (select id::text from produccion.fabricaciones where lote = 'L-E-061'), true);
insert into _tap (l) select is(
  (produccion.asignar_tanque('00000000-0000-0000-0000-0000000061d0', '00000000-0000-0000-0000-0000000000c1')->>'ok')::boolean,
  true, 'asignar_tanque acepta un tanque ocupado');
reset role;
update produccion.fabricaciones set litros = 2500 where id = '00000000-0000-0000-0000-0000000061d0';
set local role authenticated;
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000061d0', null)->>'ok', 'true', 'se le puede sacar');
insert into _tap (l) select is(
  produccion.asignar_tanque('00000000-0000-0000-0000-0000000061d0', '00000000-0000-0000-0000-0000000000c1')->>'codigo',
  'CAPACIDAD_EXCEDIDA', 'la capacidad se sigue controlando');
reset role;
update produccion.fabricaciones set litros = 600 where id = '00000000-0000-0000-0000-0000000061d0';
set local role authenticated;
select produccion.asignar_tanque('00000000-0000-0000-0000-0000000061d0', '00000000-0000-0000-0000-0000000000c1');

-- 2. con el tanque ocupado no se inicia ni se verifica
insert into _tap (l) select is(
  (select r->>'codigo' || '/' || (r->>'detalle')
   from produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000061b0', 'iniciar', '00000000-0000-0000-0000-0000000000e1') r),
  'TANQUE_OCUPADO/T-TEST', 'iniciar con el tanque ocupado: TANQUE_OCUPADO con el código');
insert into _tap (l) select is(
  (select r->>'codigo' || '/' || (r->>'detalle')
   from produccion.verificar_tanque_limpio('00000000-0000-0000-0000-0000000061b0', '00000000-0000-0000-0000-0000000000e1') r),
  'TANQUE_OCUPADO/T-TEST', 'verificar el tanque limpio con el tanque ocupado: TANQUE_OCUPADO');
insert into _tap (l) select is(
  produccion.crear_granel_stock('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 500, 'L-STK-061')->>'codigo',
  'TANQUE_OCUPADO', 'granel de stock en un tanque ocupado: TANQUE_OCUPADO');
reset role;
insert into _tap (l) select throws_ok(
  $q$update produccion.fabricaciones set estado = 'fabricando' where id = '00000000-0000-0000-0000-0000000061b0'$q$,
  '23505', null, 'la base no deja dos en marcha en el mismo tanque');
set local role authenticated;

-- 3. vistas
insert into _tap (l) select is(
  (select string_agg(id::text || ':' || tanque_ocupado, ',' order by id) from produccion.v_flujo
   where id in ('00000000-0000-0000-0000-0000000061a0', '00000000-0000-0000-0000-0000000061b0')),
  '00000000-0000-0000-0000-0000000061a0:false,00000000-0000-0000-0000-0000000061b0:true',
  'v_flujo: la en cola trae tanque_ocupado; la que ocupa, no');
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_flujo where tanque_codigo = 'T-TEST' and entidad = 'fabricacion'), 6,
  'v_flujo: una fila por fabricación');
insert into _tap (l) select is(
  (select count(*)::int || '/' || min(estado) || '/' || min(fabricacion_id::text) from produccion.v_tanque_estado
   where tanque_id = '00000000-0000-0000-0000-0000000000c1'),
  '1/fabricando/00000000-0000-0000-0000-0000000061a0', 'v_tanque_estado: un tanque, con su ocupante real');
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_historial where tanque_codigo = 'T-TEST'), 6, 'v_historial no duplica');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select tanque_ocupado from produccion.v_tareas where id = '00000000-0000-0000-0000-0000000061b0'),
  true, 'v_tareas (tablet) trae tanque_ocupado');
insert into _tap (l) select is(
  (select count(*)::int from produccion.v_tareas where entidad = 'fabricacion' and tanque_codigo = 'T-TEST'), 6,
  'v_tareas: una fila por fabricación');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
reset role;
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'tanque_libre'), 0, 'con el tanque ocupado no hay alerta');

-- 4. el tanque queda libre: alerta en la primera de la cola
set local role authenticated;
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000061a0', 'cancelar');
reset role;
insert into _tap (l) select is(
  (select string_agg(entidad || ':' || entidad_id::text || ':' || texto, ',') from produccion.alertas where tipo = 'tanque_libre'),
  'fabricacion:00000000-0000-0000-0000-0000000061b0:T-TEST quedó libre: podés iniciar Lavandina-test (lote L-B).',
  'el tanque libre avisa en la primera de la cola');
insert into _tap (l) select is(
  (select count(*)::int || '/' || min(estado) || '/' || min(fabricacion_id::text) from produccion.v_tanque_estado
   where tanque_id = '00000000-0000-0000-0000-0000000000c1'),
  '1/cola/00000000-0000-0000-0000-0000000061b0', 'v_tanque_estado: libre con cola muestra la primera (una fila)');
insert into _tap (l) select is(
  (select bool_or(tanque_ocupado) from produccion.v_flujo where tanque_codigo = 'T-TEST'), false,
  'v_flujo: ya ninguna figura con el tanque ocupado');
insert into _tap (l) select ok(
  pg_get_functiondef('produccion._push_alerta()'::regprocedure) like '%''tanque_libre'' then ''Tanque libre''%',
  'el push tiene título para tanque_libre');

-- 5. la primera se va a otro tanque (libre): la alerta pasa a la siguiente y en el nuevo no avisa
set local role authenticated;
select produccion.asignar_tanque('00000000-0000-0000-0000-0000000061b0', '00000000-0000-0000-0000-0000000061c2');
reset role;
insert into _tap (l) select is(
  (select string_agg(entidad_id::text, ',') from produccion.alertas where tipo = 'tanque_libre'),
  '00000000-0000-0000-0000-0000000061c0', 'se fue a otro tanque: la alerta pasa a la siguiente (y no avisa en el nuevo)');

-- 6. la siguiente se cancela: pasa a la otra
set local role authenticated;
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000061c0', 'cancelar');
reset role;
insert into _tap (l) select is(
  (select string_agg(entidad_id::text, ',') from produccion.alertas where tipo = 'tanque_libre'),
  '00000000-0000-0000-0000-0000000061d0', 'cancelada: la alerta pasa a la siguiente');

-- 7. el orden de la cola cambia: la alerta sigue a la primera
update produccion.fabricaciones set orden_cola = -100 where id = current_setting('t.e')::uuid;
insert into _tap (l) select is(
  (select string_agg(entidad_id::text, ',') from produccion.alertas where tipo = 'tanque_libre'),
  current_setting('t.e'), 'reordenada la cola: la alerta va a la nueva primera');

-- 8. se inicia: la alerta se va y las demás ven el tanque ocupado
set local role authenticated;
insert into _tap (l) select is(
  produccion.accion('fabricacion', current_setting('t.e')::uuid, 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'estado',
  'fabricando', 'con el tanque libre se inicia');
reset role;
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'tanque_libre'), 0, 'iniciada: no queda alerta');
set local role authenticated;
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000061d0', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TANQUE_OCUPADO', 'la otra en cola ya no se inicia');
insert into _tap (l) select is(
  (select tanque_ocupado from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000061d0'), true,
  'v_flujo: la otra figura con el tanque ocupado');

-- 9. granel de stock en un tanque con solo cola (libre): se crea, la ocupa; borrado, el tanque queda libre
insert into _tap (l) select is(
  (produccion.crear_granel_stock('00000000-0000-0000-0000-0000000061c2', '00000000-0000-0000-0000-0000000000d1', 500, 'L-STK-061B')->>'ok')::boolean,
  true, 'granel de stock en un tanque con solo cola: se crea');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000061b0', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TANQUE_OCUPADO', 'la de la cola espera al granel');
reset role;
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'tanque_libre'), 0, 'sin alerta mientras el granel ocupa el tanque');
delete from produccion.fabricaciones where lote = 'L-STK-061B';
insert into _tap (l) select is(
  (select string_agg(entidad_id::text, ',') from produccion.alertas where tipo = 'tanque_libre'),
  '00000000-0000-0000-0000-0000000061b0', 'borrado el granel, el tanque libre avisa');

-- 10. la que tenía la alerta pasa a un tanque ocupado: la alerta se va (no queda nadie en cola en T-TEST2)
set local role authenticated;
select produccion.asignar_tanque('00000000-0000-0000-0000-0000000061b0', '00000000-0000-0000-0000-0000000000c1');
reset role;
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'tanque_libre'), 0, 'se fue a un tanque ocupado: sin alerta');

-- 11. la ocupante pasa por control y se finaliza: avisa en la primera de la cola
update produccion.fabricaciones set estado = 'para_envasar' where id = current_setting('t.e')::uuid;
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'tanque_libre'), 0, 'para envasar el tanque sigue ocupado');
update produccion.fabricaciones set estado = 'finalizada', fin = now() where id = current_setting('t.e')::uuid;
insert into _tap (l) select is(
  (select string_agg(entidad_id::text, ',') from produccion.alertas where tipo = 'tanque_libre'),
  '00000000-0000-0000-0000-0000000061b0', 'finalizada la ocupante, avisa en la primera de la cola');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
