-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- La fabricante asigna o cambia el tanque de una fabricación en cola desde la tablet (071).
insert into _tap (l) select plan(9);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.tanques (id, codigo, capacidad_l, orden) values
  ('00000000-0000-0000-0000-0000000000c2', 'T-TEST2', 2000, 2),
  ('00000000-0000-0000-0000-0000000000c3', 'T-CHICO', 100, 3);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado) values
  ('00000000-0000-0000-0000-000000000710', null, '00000000-0000-0000-0000-0000000000d1', 1000, 'cola');
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio, tanque_limpio_at) values
  ('00000000-0000-0000-0000-000000000711', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 500, 'fabricando', now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
-- tablet sin fabricante, u operaria que no es fabricante
insert into _tap (l) select is(produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', '00000000-0000-0000-0000-0000000000c1')->>'codigo',
  'NO_AUTORIZADO', 'tablet sin fabricante: NO_AUTORIZADO');
insert into _tap (l) select is(produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'ROL_NO_PERMITIDO', 'operaria (no fabricante): ROL_NO_PERMITIDO');
-- la fabricante asigna y la orden sigue en cola
insert into _tap (l) select is((produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'fabricante asigna el tanque');
reset role;
insert into _tap (l) select is((select estado || '/' || tanque_id::text from produccion.fabricaciones where id = '00000000-0000-0000-0000-000000000710'),
  'cola/00000000-0000-0000-0000-0000000000c1', 'queda en cola con el tanque');
insert into _tap (l) select is((select empleado_id::text || ' ' || (datos->'tanque'->>'despues') from produccion.eventos
  where entidad_id = '00000000-0000-0000-0000-000000000710' and accion = 'editar'),
  '00000000-0000-0000-0000-0000000000e1 T-TEST', 'el evento lleva a la fabricante y el tanque');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
-- cambiar a uno ocupado por otra fabricación (no en cola): TANQUE_OCUPADO; chico: CAPACIDAD_EXCEDIDA; sin tanque: no
insert into _tap (l) select is(produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'CAPACIDAD_EXCEDIDA', 'tanque chico: CAPACIDAD_EXCEDIDA');
insert into _tap (l) select is(produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', null, '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'DATOS_INVALIDOS', 'la tablet no deja sin tanque');
insert into _tap (l) select is(produccion.asignar_tanque('00000000-0000-0000-0000-000000000711', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TRANSICION_INVALIDA', 'fabricación ya iniciada: TRANSICION_INVALIDA');
-- el panel sigue igual (sin fabricante)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.asignar_tanque('00000000-0000-0000-0000-000000000710', null)->>'ok')::boolean,
  true, 'el panel lo deja sin tanque');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
