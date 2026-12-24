-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- 075: el pallet suma a lo hecho por una operaria (cierra su tramo con las unidades y le abre otro).
insert into _tap (l) select plan(22);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- V1 envasado activo con E2 y E5; V2 finalizado por E2 (sin nadie abierta); V3 activo sin participaciones
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000075b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L75', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000075e1', '00000000-0000-0000-0000-0000000075b1', '00000000-0000-0000-0000-0000000000f1', 500, 'activo', now(), null),
  ('00000000-0000-0000-0000-0000000075e2', '00000000-0000-0000-0000-0000000075b1', '00000000-0000-0000-0000-0000000000f1', 100, 'finalizado', now(), now()),
  ('00000000-0000-0000-0000-0000000075e3', '00000000-0000-0000-0000-0000000075b1', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', now(), null);
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad) values
  ('envasado', '00000000-0000-0000-0000-0000000075e1', '00000000-0000-0000-0000-0000000000e2', now() - interval '2 hours', null, null, null),
  ('envasado', '00000000-0000-0000-0000-0000000075e1', '00000000-0000-0000-0000-0000000000e5', now() - interval '1 hour', null, null, null),
  ('envasado', '00000000-0000-0000-0000-0000000075e2', '00000000-0000-0000-0000-0000000000e2', now() - interval '3 hours', now() - interval '1 hour', 100, 'u');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
-- 1. con dos trabajando hay que decir de quién es
select set_config('t.r', produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e1', 120)::text, true);
insert into _tap (l) select is(current_setting('t.r')::jsonb->>'codigo', 'PALLET_SIN_OPERARIA', 'con dos trabajando pide de quién es');
insert into _tap (l) select is((select count(*)::int from jsonb_array_elements_text((current_setting('t.r')::jsonb->>'detalle')::jsonb)), 2,
  'y manda las dos candidatas');
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e1', 120, null,
  '00000000-0000-0000-0000-0000000000e1')->>'codigo', 'PALLET_SIN_OPERARIA', 'una que no está en la orden no puede ser la dueña');
select set_config('t.r', produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e1', 120, null,
  '00000000-0000-0000-0000-0000000000e2')::text, true);
reset role;
insert into _tap (l) select is(current_setting('t.r')::jsonb->>'empleado_id', '00000000-0000-0000-0000-0000000000e2', 'eligiendo a Rosa se declara');
insert into _tap (l) select is((select cantidad::int || ' ' || unidad from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-0000000075e1' and empleado_id = '00000000-0000-0000-0000-0000000000e2' and hasta is not null),
  '120 u', 'su tramo se cierra con las 120 u del pallet');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-0000000075e1' and empleado_id = '00000000-0000-0000-0000-0000000000e2' and hasta is null),
  1, 'y sigue en la orden con un tramo nuevo');
insert into _tap (l) select is((select (empleado_id = '00000000-0000-0000-0000-0000000000e2' and participacion_id is not null)::text
  from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000075e1'), 'true', 'el pallet queda a su nombre y ligado al tramo');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-0000000075e1' and empleado_id = '00000000-0000-0000-0000-0000000000e5' and hasta is null),
  1, 'el tramo de Inés no se toca');

-- 2. editar cambia la cantidad del tramo; borrar lo deja en 0 con motivo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.editar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000075e1'), 110)->>'ok',
  'true', 'se editan las unidades');
reset role;
insert into _tap (l) select is((select cantidad::int from produccion.participaciones p join produccion.pallets pl on pl.participacion_id = p.id
  where pl.entidad_id = '00000000-0000-0000-0000-0000000075e1'), 110, 'el tramo pasa a 110 u');
select set_config('t.tramo', (select participacion_id::text from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000075e1'), true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000075e1'))->>'ok',
  'true', 'se borra el pallet');
reset role;
insert into _tap (l) select is((select cantidad::int || ' · ' || motivo from produccion.participaciones where id = current_setting('t.tramo')::uuid),
  '0 · Pallet borrado', 'su tramo queda en 0 con motivo');

-- 3. orden finalizada: va a la única que pasó, en un tramo instantáneo; borrarlo lo borra
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e2', 40)::text, true);
reset role;
insert into _tap (l) select is(current_setting('t.r')::jsonb->>'empleado_id', '00000000-0000-0000-0000-0000000000e2', 'finalizada: va a la única que pasó');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-0000000075e2' and desde = hasta and cantidad = 40), 1, 'en un tramo instantáneo de 40 u');
insert into _tap (l) select is((select sum(cantidad)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000075e2'),
  140, 'suma a lo hecho por ella');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.borrar_pallet((select id from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000075e2'));
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000075e2'),
  1, 'borrar el pallet borra el tramo instantáneo');

-- 4. sin nadie que haya pasado no hay dueña
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e3', 10)->>'codigo',
  'PALLET_SIN_OPERARIA', 'sin operarias en la orden no se declara');

-- 5. adjudicar: solo pallets viejos (sin tramo) y solo a quien pasó por la orden
reset role;
insert into produccion.pallets (id, entidad, entidad_id, numero, unidades, retirado_at) values
  ('00000000-0000-0000-0000-0000000075a1', 'envasado', '00000000-0000-0000-0000-0000000075e1', 9, 30, now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.adjudicar_pallet('00000000-0000-0000-0000-0000000075a1', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'DATOS_INVALIDOS', 'no se adjudica a quien no pasó por la orden');
insert into _tap (l) select is(produccion.adjudicar_pallet('00000000-0000-0000-0000-0000000075a1', '00000000-0000-0000-0000-0000000000e5')->>'ok',
  'true', 'se adjudica a Inés');
reset role;
insert into _tap (l) select is((select (empleado_id = '00000000-0000-0000-0000-0000000000e5' and participacion_id is null)::text
  from produccion.pallets where id = '00000000-0000-0000-0000-0000000075a1'), 'true', 'solo el nombre: sin tramo');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad_id = '00000000-0000-0000-0000-0000000075e1' and empleado_id = '00000000-0000-0000-0000-0000000000e5'), 1,
  'adjudicar no toca las cantidades de Inés');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000075e1', 5, null,
  '00000000-0000-0000-0000-0000000000e5')::text, true);
insert into _tap (l) select is(produccion.adjudicar_pallet((current_setting('t.r')::jsonb->>'id')::uuid, '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'TRANSICION_INVALIDA', 'un pallet nuevo no cambia de dueña');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
