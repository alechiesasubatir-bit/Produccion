-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Declarar merma y sobrante a Macrosoft (050): el TXT, todo o nada, el bloqueo de lo declarado y Drive.
insert into _tap (l) select plan(24);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;
create temp table _r (k text primary key, v jsonb);
grant all on pg_temp._r to public;

-- fixtures: dos artículos, un envasado finalizado (V1) y uno cancelado (V2) de una fabricación de prueba
insert into produccion.articulos (codigo, descripcion) values ('TEST-A1', 'Artículo uno x 1 L'), ('TEST-A2', 'Artículo dos x 5 L');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000050b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L50', 'finalizada', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000050e1', '00000000-0000-0000-0000-0000000050b0', '00000000-0000-0000-0000-0000000000f1', 10, 'finalizado', now() - interval '1 hour', now()),
  ('00000000-0000-0000-0000-0000000050e2', '00000000-0000-0000-0000-0000000050b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cancelado', now() - interval '1 hour', null);
insert into produccion.sobrantes_mermas (id, entidad, entidad_id, tipo, articulo_codigo, descripcion, unidades, cargado_at) values
  ('00000000-0000-0000-0000-000000005001', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'merma', 'TEST-A1', 'Artículo uno x 1 L', 3, now() - interval '50 minutes'),
  ('00000000-0000-0000-0000-000000005002', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'merma', 'TEST-A2', 'Artículo dos x 5 L', 12, now() - interval '40 minutes'),
  ('00000000-0000-0000-0000-000000005003', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'sobrante', 'TEST-A1', 'Artículo uno x 1 L', 4, now() - interval '30 minutes'),
  ('00000000-0000-0000-0000-000000005004', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'sobrante', 'TEST-A1', 'Artículo uno x 1 L', 1, now() - interval '20 minutes'),
  ('00000000-0000-0000-0000-000000005005', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'merma', 'TEST-A1', 'Artículo uno x 1 L', 2, now() - interval '10 minutes'),
  ('00000000-0000-0000-0000-000000005006', 'envasado', '00000000-0000-0000-0000-0000000050e2', 'merma', 'TEST-A2', 'Artículo dos x 5 L', 7, now() - interval '5 minutes'),
  ('00000000-0000-0000-0000-000000005007', 'envasado', '00000000-0000-0000-0000-0000000050e1', 'merma', 'TEST-A2', 'Artículo dos x 5 L', 9, now() - interval '4 minutes');
insert into _r values ('drive0', to_jsonb((select version from produccion.drive_envios where clave = 'final:envasado:00000000-0000-0000-0000-0000000050e1')));

set local role authenticated;
-- 10. encargada: no autorizada
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-000000005001']::uuid[])->>'codigo',
  'NO_AUTORIZADO', 'encargada: no declara');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
-- 9. datos inválidos
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', '{}'::uuid[])->>'codigo', 'DATOS_INVALIDOS', 'sin renglones');
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000005001']::uuid[])->>'codigo',
  'DATOS_INVALIDOS', 'renglón repetido');
insert into _tap (l) select is(produccion.declarar_macrosoft('otro', array['00000000-0000-0000-0000-000000005001']::uuid[])->>'codigo', 'DATOS_INVALIDOS', 'tipo inválido');

-- 1-4. merma de dos renglones
insert into _r values ('m', produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-000000005002', '00000000-0000-0000-0000-000000005001']::uuid[]));
insert into _tap (l) select is((select v->>'contenido' from _r where k = 'm'), E'TEST-A1,-3\r\nTEST-A2,-12', 'egreso: «código,-unidades», CRLF, sin fin de línea al final, por cargado_at');
insert into _tap (l) select is((select v->>'archivo' from _r where k = 'm'),
  'STOCK_' || to_char(now() at time zone 'America/Montevideo', 'DD-MM-YYYY') || '_EGRESO.txt', 'nombre del egreso con la fecha');
insert into _tap (l) select is((select count(*)::int from produccion.sobrantes_mermas
  where declaracion_id = (select (v->>'id')::uuid from _r where k = 'm')), 2, 'los dos renglones quedan declarados');
insert into _tap (l) select ok((select d.renglones = 2 and d.tipo = 'merma' and d.declarado_por = '00000000-0000-0000-0000-0000000000a1'
    and d.contenido = E'TEST-A1,-3\r\nTEST-A2,-12' and d.declarado_email = 'test-panel@prodcontrol.test'
  from produccion.declaraciones_macrosoft d where d.id = (select (v->>'id')::uuid from _r where k = 'm')), 'la declaración guarda renglones, quién y el TXT');

-- 3. sobrante: mismo código dos veces, sin sumar
insert into _r values ('s', produccion.declarar_macrosoft('sobrante', array['00000000-0000-0000-0000-000000005003', '00000000-0000-0000-0000-000000005004']::uuid[]));
insert into _tap (l) select is((select v->>'contenido' from _r where k = 's'), E'TEST-A1, 4\r\nTEST-A1, 1', 'ingreso: «código, unidades», una línea por renglón');
insert into _tap (l) select is((select v->>'archivo' from _r where k = 's'),
  'STOCK_' || to_char(now() at time zone 'America/Montevideo', 'DD-MM-YYYY') || '_INGRESO.txt', 'nombre del ingreso con la fecha');

-- 5. ya declarado → nada (todo o nada)
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000005005']::uuid[])->>'codigo',
  'NO_DISPONIBLE', 'ya declarado');
insert into _tap (l) select ok((select declaracion_id is null from produccion.sobrantes_mermas where id = '00000000-0000-0000-0000-000000005005'), 'el pendiente que iba junto no se declaró');
-- 6-8. otro tipo, orden cancelada, inexistente
insert into _tap (l) select is(produccion.declarar_macrosoft('sobrante', array['00000000-0000-0000-0000-000000005005']::uuid[])->>'codigo', 'NO_DISPONIBLE', 'renglón de otro tipo');
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-000000005006']::uuid[])->>'codigo', 'NO_DISPONIBLE', 'orden cancelada');
insert into _tap (l) select is(produccion.declarar_macrosoft('merma', array['00000000-0000-0000-0000-0000000050ff']::uuid[])->>'codigo', 'NO_DISPONIBLE', 'renglón inexistente');

-- 11. lo declarado no se corrige ni se borra
insert into _tap (l) select is(produccion.editar_sobrante_merma('00000000-0000-0000-0000-000000005001', 8)->>'codigo', 'YA_DECLARADO', 'editar declarado');
insert into _tap (l) select is(produccion.borrar_sobrante_merma('00000000-0000-0000-0000-000000005001')->>'codigo', 'YA_DECLARADO', 'borrar declarado');
reset role;
insert into _tap (l) select is((select unidades from produccion.sobrantes_mermas where id = '00000000-0000-0000-0000-000000005001'), 3, 'el declarado sigue igual');

-- 12. Drive: declarar no re-marca el comprobante; corregir un pendiente sí
insert into _tap (l) select is((select version from produccion.drive_envios where clave = 'final:envasado:00000000-0000-0000-0000-0000000050e1'),
  (select (v)::int from _r where k = 'drive0'), 'declarar no cambia el envío del comprobante');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.editar_sobrante_merma('00000000-0000-0000-0000-000000005005', 6)->>'ok', 'true', 'editar un pendiente sigue andando');
insert into _tap (l) select is(produccion.borrar_sobrante_merma('00000000-0000-0000-0000-000000005007')->>'ok', 'true', 'borrar un pendiente sigue andando');
reset role;
insert into _tap (l) select ok((select version from produccion.drive_envios where clave = 'final:envasado:00000000-0000-0000-0000-0000000050e1')
  > (select (v)::int from _r where k = 'drive0'), 'corregir un pendiente sí re-marca el comprobante');

-- 13. un evento por orden afectada
insert into _tap (l) select is((select count(*)::int from produccion.eventos where datos ? 'declarado_macrosoft'
  and entidad = 'envasado' and entidad_id = '00000000-0000-0000-0000-0000000050e1'), 2, 'un evento por declaración en la orden');
insert into _tap (l) select is((select (datos->'declarado_macrosoft'->>'renglones')::int from produccion.eventos
  where datos->'declarado_macrosoft'->>'id' = (select v->>'id' from _r where k = 'm')), 2, 'el evento lleva los renglones');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
