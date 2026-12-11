-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Asignar operarias en espera (047): tabla, RPCs, NO_ASIGNADA en accion(), alerta operaria_libre, limpieza y v_flujo.asignadas.
-- Operarias de prueba: Rosa Díaz (E2) e Inés Gil (E5); Laura Paz (E1) es fabricante, Ana Baja (E3) de baja.
insert into _tap (l) select plan(61);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- órdenes: ENV1 y ENV2 en cola, ENV3 finalizado, de una fabricación lista para envasar
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L47', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000047e1', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, null),
  ('00000000-0000-0000-0000-0000000047e2', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, null),
  ('00000000-0000-0000-0000-0000000047e3', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'finalizado', now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. reemplazo del conjunto
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'el panel asigna dos operarias');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047e1'),
  2, 'dos filas en asignaciones (el panel las lee)');
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'volver a asignar con una sola');
insert into _tap (l) select is((select string_agg(empleado_id::text, ',') from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047e1'),
  '00000000-0000-0000-0000-0000000000e5', 'reemplaza el conjunto: queda solo Inés');

-- 2. movida entre órdenes
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas',
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","entidad":"envasado","entidad_id":"00000000-0000-0000-0000-0000000047e1"}]'::jsonb,
  'asignarla a otra orden la mueve y lo informa');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047e1'),
  0, 'la orden de antes quedó sin asignadas');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047e2'),
  1, 'la nueva orden la tiene');
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas', '[]'::jsonb, 'sin movidas si ya estaba en esta orden');

-- 3. lista vacía quita todas
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e2', '{}')->>'ok')::boolean,
  true, 'lista vacía: ok');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047e2'),
  0, 'lista vacía borra todas las de la orden');

-- 4. permisos, rol y estado
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e1']::uuid[])->>'codigo', 'ROL_NO_PERMITIDO', 'una fabricante no se asigna');
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e3']::uuid[])->>'codigo', 'ROL_NO_PERMITIDO', 'una operaria de baja no se asigna');
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e3',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'codigo', 'TRANSICION_INVALIDA', 'una orden finalizada no se asigna');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'codigo', 'NO_AUTORIZADO', 'la planta no asigna');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'codigo', 'NO_AUTORIZADO', 'la encargada sin p_registra no asigna');
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[], '00000000-0000-0000-0000-0000000000e4')->>'ok')::boolean,
  true, 'la encargada con p_registra asigna');
insert into _tap (l) select is((select registra_empleado::text from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2'),
  '00000000-0000-0000-0000-0000000000e4', 'queda quién la registró');

-- 5. accion(): solo una asignada inicia; al iniciar se borra la suya
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((select r->>'codigo' || '|' || (r->>'detalle') from (select produccion.accion('envasado',
  '00000000-0000-0000-0000-0000000047e1', 'iniciar', '00000000-0000-0000-0000-0000000000e5') r) x),
  'NO_ASIGNADA|Rosa Díaz', 'iniciar con otra persona: NO_ASIGNADA con los nombres de las asignadas');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047e1', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'iniciar con la asignada: ok');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2'),
  0, 'la que inició ya no está en espera');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047e2', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'una orden sin asignadas se inicia con cualquiera');

-- 6. sumarse no se restringe y borra la asignación de quien se suma
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047e2', 'pausar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'se pausa ENV2 (Inés queda libre)');
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'asignar a una orden ya activa');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047e1', 'sumarse',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'la asignada se suma');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  0, 'la que se sumó ya no está en espera');

-- 7. quitar_asignacion
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047e2',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'ok')::boolean, true, 'asignar una ocupada a una orden pausada');
insert into _tap (l) select is((produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean,
  true, 'quitar_asignacion: ok');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2'),
  0, 'quitar_asignacion borra la fila');

-- 8. alerta operaria_libre, limpieza y v_flujo.asignadas (Task 2)
-- Órdenes nuevas con descripción (es el título): A, C, D en cola; B y H activos; F fraccionado activo.
-- ENV1 (activo, Rosa en operaria_1) se pausa y Rosa e Inés lo dejan, sin asignaciones de por medio (sin alertas).
update produccion.envasados set estado = 'pausado' where id = '00000000-0000-0000-0000-0000000047e1';
update produccion.participaciones set hasta = now() where entidad_id = '00000000-0000-0000-0000-0000000047e1' and hasta is null;
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, descripcion) values
  ('00000000-0000-0000-0000-0000000047a1', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, 'Orden A'),
  ('00000000-0000-0000-0000-0000000047a2', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'activo', now(), 'Orden B'),
  ('00000000-0000-0000-0000-0000000047a3', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, 'Orden C'),
  ('00000000-0000-0000-0000-0000000047a4', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null, 'Orden D'),
  ('00000000-0000-0000-0000-0000000047a5', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'activo', now(), 'Orden H');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado, inicio, descripcion) values
  ('00000000-0000-0000-0000-0000000047a6', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'activo', now(), 'Frac F');
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000047a2', '00000000-0000-0000-0000-0000000000e2'),
  ('envasado', '00000000-0000-0000-0000-0000000047a2', '00000000-0000-0000-0000-0000000000e5'),
  ('fraccionado', '00000000-0000-0000-0000-0000000047a6', '00000000-0000-0000-0000-0000000000e5');
create temp view _libre as
  select entidad_id, texto, leida from produccion.alertas where tipo = 'operaria_libre';
grant select on _libre to public;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a1',
  array['00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true,
  'A en espera de Rosa e Inés (ocupadas en B)');
reset role;
insert into _tap (l) select is((select count(*)::int from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  0, 'crear la asignación no alerta');

-- Rosa sale de B: queda libre
update produccion.participaciones set hasta = now()
where entidad_id = '00000000-0000-0000-0000-0000000047a2' and empleado_id = '00000000-0000-0000-0000-0000000000e2' and hasta is null;
insert into _tap (l) select is((select string_agg(texto, ' | ') from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  'Rosa Díaz quedó libre: puede iniciar Orden A.', 'Rosa libre: una alerta en A, «puede iniciar»');
update produccion.alertas set leida = true where tipo = 'operaria_libre' and entidad_id = '00000000-0000-0000-0000-0000000047a1';

-- Inés sale de B pero sigue activa en F: no cambia
update produccion.participaciones set hasta = now()
where entidad_id = '00000000-0000-0000-0000-0000000047a2' and empleado_id = '00000000-0000-0000-0000-0000000000e5' and hasta is null;
insert into _tap (l) select is((select texto || '|' || leida from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  'Rosa Díaz quedó libre: puede iniciar Orden A.|true', 'Inés sigue ocupada en F: sin cambio ni aviso nuevo');

-- Inés sale de F: las dos libres en una sola alerta, que vuelve a quedar sin leer
update produccion.participaciones set hasta = now()
where entidad_id = '00000000-0000-0000-0000-0000000047a6' and empleado_id = '00000000-0000-0000-0000-0000000000e5' and hasta is null;
insert into _tap (l) select is((select texto || '|' || leida from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  'Rosa Díaz y Inés Gil quedaron libres: pueden iniciar Orden A.|false', 'dos libres: una alerta con los dos nombres, sin leer');

-- quitar a Inés: el texto queda solo con Rosa
set local role authenticated;
insert into _tap (l) select is((produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'se quita a Inés');
reset role;
insert into _tap (l) select is((select string_agg(texto, ' | ') from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  'Rosa Díaz quedó libre: puede iniciar Orden A.', 'una de dos se va: el texto queda con la otra');

-- Rosa inicia A: su asignación y la alerta se van
set local role authenticated;
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047a1', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'Rosa inicia A');
reset role;
insert into _tap (l) select is((select count(*)::int from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  0, 'al iniciar, la alerta de A se borra');

-- Inés activa en B y en espera de A (ya activa); se pausa B → «puede sumarse a»
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000047a2', '00000000-0000-0000-0000-0000000000e5');
set local role authenticated;
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés (ocupada en B) en espera de A');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047a2', 'pausar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'se pausa B');
reset role;
insert into _tap (l) select is((select string_agg(texto, ' | ') from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  'Inés Gil quedó libre: puede sumarse a Orden A.', 'B sale de activo: alerta «puede sumarse a» en A');

-- mover a Inés a C: la alerta de A se va
set local role authenticated;
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a3',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés pasa a C');
reset role;
insert into _tap (l) select is((select count(*)::int from _libre where entidad_id in ('00000000-0000-0000-0000-0000000047a1', '00000000-0000-0000-0000-0000000047a3')),
  0, 'la alerta de A se borra y C no alerta (se asignó libre)');

-- Rosa (activa en A) en espera de C; Inés vuelve a A; se finaliza A
set local role authenticated;
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a3',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'ok')::boolean, true, 'C en espera solo de Rosa');
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'A (activa) en espera de Inés');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047a1', 'finalizar', null, null,
  jsonb_build_array(jsonb_build_object('empleado_id', '00000000-0000-0000-0000-0000000000e2', 'cantidad', 10, 'unidad', 'u')))->>'ok')::boolean,
  true, 'se finaliza A');
reset role;
insert into _tap (l) select is((select string_agg(texto, ' | ') from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a3'),
  'Rosa Díaz quedó libre: puede iniciar Orden C.', 'al finalizar A, Rosa queda libre: alerta en C');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047a1'),
  0, 'A finalizada: sin asignaciones');

-- cancelar C con Rosa en espera
set local role authenticated;
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047a3', 'cancelar')->>'ok')::boolean,
  true, 'se cancela C');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047a3')
  || '|' || (select count(*) from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a3'), '0|0', 'C cancelada: sin asignaciones ni alerta');

-- borrar_envasados_excedidos sobre una fabricación cuyo envasado en cola tenía asignadas (con alerta)
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000047c9', 'T-47', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000047c0', '00000000-0000-0000-0000-0000000047c9', '00000000-0000-0000-0000-0000000000d1', 100, 'L47G', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000047c1', '00000000-0000-0000-0000-0000000047c0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000047c2', '00000000-0000-0000-0000-0000000047c0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000047c3', '00000000-0000-0000-0000-0000000047c0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000047a5', '00000000-0000-0000-0000-0000000000e2');
set local role authenticated;
select produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047c1', array['00000000-0000-0000-0000-0000000000e2']::uuid[]);
reset role;
update produccion.participaciones set hasta = now()
where entidad_id = '00000000-0000-0000-0000-0000000047a5' and empleado_id = '00000000-0000-0000-0000-0000000000e2' and hasta is null;
insert into _tap (l) select is((select count(*)::int from _libre where entidad_id = '00000000-0000-0000-0000-0000000047c1'),
  1, 'el envasado en cola tiene su alerta operaria_libre');
set local role authenticated;
insert into _tap (l) select is((produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000047c0')->>'ok')::boolean,
  true, 'borrar_envasados_excedidos: ok');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where entidad_id = '00000000-0000-0000-0000-0000000047c1')
  || '|' || (select count(*) from _libre where entidad_id = '00000000-0000-0000-0000-0000000047c1'), '0|0', 'borrado: sin asignaciones ni alerta');

-- v_flujo.asignadas: Inés en espera de D, ocupada en H
insert into produccion.participaciones (entidad, entidad_id, empleado_id) values
  ('envasado', '00000000-0000-0000-0000-0000000047a5', '00000000-0000-0000-0000-0000000000e5');
set local role authenticated;
select produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047a4', array['00000000-0000-0000-0000-0000000000e5']::uuid[]);
insert into _tap (l) select is((select asignadas from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000047a4'),
  '[{"empleado_id": "00000000-0000-0000-0000-0000000000e5", "nombre": "Inés Gil", "ocupada_en": "Orden H"}]'::jsonb,
  'v_flujo.asignadas: nombre y dónde está ocupada (lo lee el panel)');
insert into _tap (l) select is((select asignadas from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000047b1'),
  '[]'::jsonb, 'v_flujo.asignadas en fabricaciones: []');
reset role;

-- 9. entrar por reanudar o por arranque_general también borra la asignación; la Pausa General no avisa
-- R: envasado pausado sin nadie. Rosa (libre) en espera de R; se reanuda R con ella.
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, descripcion) values
  ('00000000-0000-0000-0000-0000000047d1', '00000000-0000-0000-0000-0000000047b1', '00000000-0000-0000-0000-0000000000f1', 10, 'pausado', now(), 'Orden R');
set local role authenticated;
select produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047d1', array['00000000-0000-0000-0000-0000000000e2']::uuid[]);
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000047d1', 'reanudar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'la asignada reanuda R (no tenía a nadie)');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2'),
  0, 'la que entró por reanudar ya no está en espera');

-- Pausa General con Inés trabajando en H y en espera de D: queda libre, pero sin alerta nueva (sin push)
select set_config('t.cant', (select coalesce(jsonb_agg(jsonb_build_object('entidad', p.entidad, 'entidad_id', p.entidad_id,
  'empleado_id', p.empleado_id, 'cantidad', 1, 'unidad', 'u')), '[]'::jsonb)::text
  from produccion.participaciones p where p.hasta is null and p.entidad in ('envasado', 'fraccionado')), true);
set local role authenticated;
insert into _tap (l) select is((produccion.pausa_general(current_setting('t.cant')::jsonb)->>'ok')::boolean, true, 'Pausa General: ok');
reset role;
insert into _tap (l) select is((select count(*)::int from _libre where entidad_id = '00000000-0000-0000-0000-0000000047a4'),
  0, 'con la Pausa General abierta no sale «Operaria libre» (sin push)');

-- Rosa en espera de R (pausado por la Pausa General); el arranque la vuelve a poner en R
set local role authenticated;
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000047d1',
  array['00000000-0000-0000-0000-0000000000e2']::uuid[])->>'ok')::boolean, true, 'Rosa en espera de R (pausado)');
insert into _tap (l) select is((produccion.arranque_general(jsonb_build_array(jsonb_build_object('entidad', 'envasado',
  'entidad_id', '00000000-0000-0000-0000-0000000047d1', 'empleados', array['00000000-0000-0000-0000-0000000000e2'])))->>'ok')::boolean,
  true, 'arranque_general reanuda R con Rosa');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2'),
  0, 'la que entró por arranque_general ya no está en espera');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
