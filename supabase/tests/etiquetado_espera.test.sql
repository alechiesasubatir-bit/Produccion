-- Ejecutar: begin; + 053 + 054 + 055 + 056 + 057 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- La espera de etiquetado es independiente de la de envasado/fraccionado (057): una asignación por operaria
-- y por carril ('etiquetado' / 'orden'). Asignar, iniciar, sumarse y quitar solo tocan el carril propio.
-- Operarias: Inés Gil (E5) y Rosa Díaz (E2). Envasados EV, EV2 en cola; etiquetados ET, ET2, ET3 de EV.
insert into _tap (l) select plan(35);

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000057b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L57', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000057e1', '00000000-0000-0000-0000-0000000057b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000057e2', '00000000-0000-0000-0000-0000000057b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into produccion.etiquetados (id, origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000057c1', 'envasado', '00000000-0000-0000-0000-0000000057e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000057c2', 'envasado', '00000000-0000-0000-0000-0000000057e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000057c3', 'envasado', '00000000-0000-0000-0000-0000000057e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10);

-- 0. índices: una por carril (como dueño de la tabla, antes de pasar a authenticated)
insert into _tap (l) select lives_ok($$
  insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values
    ('envasado',   '00000000-0000-0000-0000-0000000057e1', '00000000-0000-0000-0000-0000000000e2'),
    ('etiquetado', '00000000-0000-0000-0000-0000000057c1', '00000000-0000-0000-0000-0000000000e2')$$,
  'una operaria puede tener una espera de envasado y otra de etiquetado');
insert into _tap (l) select throws_ok($$
  insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values
    ('etiquetado', '00000000-0000-0000-0000-0000000057c2', '00000000-0000-0000-0000-0000000000e2')$$,
  '23505', null, 'dos esperas de etiquetado para la misma operaria: no');
insert into _tap (l) select throws_ok($$
  insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values
    ('fraccionado', '00000000-0000-0000-0000-0000000057e2', '00000000-0000-0000-0000-0000000000e2')$$,
  '23505', null, 'dos esperas de envasado/fraccionado para la misma operaria: no');
delete from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e2';

do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. una espera por carril
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000057e1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés en espera de EV');
insert into _tap (l) select is(produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas', '[]'::jsonb,
  'Inés en espera de ET: no se mueve de EV');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e1,etiquetado:57c1', 'Inés espera en EV y en ET');

-- 2. moverla dentro del carril orden no toca el de etiquetado
insert into _tap (l) select is(produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000057e2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas',
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","entidad":"envasado","entidad_id":"00000000-0000-0000-0000-0000000057e1"}]'::jsonb,
  'asignarla a EV2 la mueve solo de EV');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e2,etiquetado:57c1', 'Inés espera en EV2 y sigue en ET');

-- 3. moverla dentro del carril etiquetado no toca el de orden
insert into _tap (l) select is(produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas',
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","entidad":"etiquetado","entidad_id":"00000000-0000-0000-0000-0000000057c1"}]'::jsonb,
  'asignarla a ET2 la mueve solo de ET');
insert into _tap (l) select is(produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->'movidas',
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","entidad":"etiquetado","entidad_id":"00000000-0000-0000-0000-0000000057c2"}]'::jsonb,
  'y de vuelta a ET');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e2,etiquetado:57c1', 'Inés sigue en EV2 y en ET');
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000057e2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'reasignar EV2 con la misma: ok');
insert into _tap (l) select is((produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'reasignar ET con la misma: ok');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  2, 'siguen siendo dos');

-- 4. NO_ASIGNADA sigue igual en cada carril
insert into _tap (l) select is((select r->>'codigo' || '|' || (r->>'detalle') from (select produccion.accion('envasado',
  '00000000-0000-0000-0000-0000000057e2', 'iniciar', '00000000-0000-0000-0000-0000000000e2') r) x),
  'NO_ASIGNADA|Inés Gil', 'Rosa no inicia EV2: espera Inés');
insert into _tap (l) select is((select r->>'codigo' || '|' || (r->>'detalle') from (select produccion.accion('etiquetado',
  '00000000-0000-0000-0000-0000000057c1', 'iniciar', '00000000-0000-0000-0000-0000000000e2') r) x),
  'NO_ASIGNADA|Inés Gil', 'Rosa no inicia ET: espera Inés');

-- 5. iniciar el envasado borra solo su espera de envasado
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000057e2', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'Inés inicia EV2');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'etiquetado:57c1', 'se fue la espera de EV2, sigue la de ET');

-- 6. ocupada en EV2 se la puede poner en espera de EV, y al iniciar ET se borra solo la de etiquetado
insert into _tap (l) select is((produccion.asignar_en_espera('envasado', '00000000-0000-0000-0000-0000000057e1',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés (envasando EV2) en espera de EV');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000057c1', 'iniciar',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'Inés inicia ET');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e1', 'se fue la espera de ET, sigue la de EV');

-- 7. sumarse a un etiquetado borra solo la espera de etiquetado
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000057c2', 'iniciar',
  '00000000-0000-0000-0000-0000000000e2')->>'ok')::boolean, true, 'Rosa inicia ET2');
insert into _tap (l) select is((produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c2',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés en espera de ET2');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  2, 'Inés espera en EV y en ET2');
insert into _tap (l) select is((produccion.accion('etiquetado', '00000000-0000-0000-0000-0000000057c2', 'sumarse',
  '00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean, true, 'Inés se suma a ET2');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e1', 'se fue la espera de ET2, sigue la de EV');

-- 8. quitar_asignacion con carril: solo ese; sin carril: todas
insert into _tap (l) select is((produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c3',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés en espera de ET3');
insert into _tap (l) select is((produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e5', null, 'etiquetado')->>'ok')::boolean,
  true, 'quitar a Inés de su espera de etiquetado');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'envasado:57e1', 'quitar del etiquetado deja la de EV');
insert into _tap (l) select is((produccion.asignar_en_espera('etiquetado', '00000000-0000-0000-0000-0000000057c3',
  array['00000000-0000-0000-0000-0000000000e5']::uuid[])->>'ok')::boolean, true, 'Inés otra vez en espera de ET3');
insert into _tap (l) select is((produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e5', null, 'envasado')->>'ok')::boolean,
  true, 'quitar a Inés de su espera de envasado');
insert into _tap (l) select is((select string_agg(entidad || ':' || right(entidad_id::text, 4), ',' order by entidad)
  from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  'etiquetado:57c3', 'quitar del envasado deja la de ET3');
insert into _tap (l) select is(produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e5', null, 'otra')->>'codigo',
  'DATOS_INVALIDOS', 'carril desconocido: DATOS_INVALIDOS');
insert into _tap (l) select is((produccion.quitar_asignacion('00000000-0000-0000-0000-0000000000e5')->>'ok')::boolean,
  true, 'quitar a Inés sin carril');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones where empleado_id = '00000000-0000-0000-0000-0000000000e5'),
  0, 'sin carril quita todas (como antes)');

reset role;
insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
