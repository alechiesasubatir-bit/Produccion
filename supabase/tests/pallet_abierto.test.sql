-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- 078: pallet abierto. Cada aporte es un tramo de su operaria; al cerrarlo es un pallet con la suma.
insert into _tap (l) select plan(47);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- V1 activo con E2 y E5 trabajando y E4 que ya salió; V2 activo solo con E2; V3 en cola
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000078f1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 2000, 'L78', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-0000000078e1', '00000000-0000-0000-0000-0000000078f1', '00000000-0000-0000-0000-0000000000f1', 200, 'activo', now()),
  ('00000000-0000-0000-0000-0000000078e2', '00000000-0000-0000-0000-0000000078f1', '00000000-0000-0000-0000-0000000000f1', 55, 'activo', now()),
  ('00000000-0000-0000-0000-0000000078e3', '00000000-0000-0000-0000-0000000078f1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null);
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad) values
  ('envasado', '00000000-0000-0000-0000-0000000078e1', '00000000-0000-0000-0000-0000000000e2', now() - interval '2 hours', null, null, null),
  ('envasado', '00000000-0000-0000-0000-0000000078e1', '00000000-0000-0000-0000-0000000000e5', now() - interval '1 hour', null, null, null),
  ('envasado', '00000000-0000-0000-0000-0000000078e1', '00000000-0000-0000-0000-0000000000e4', now() - interval '3 hours', now() - interval '2 hours', 20, 'u'),
  ('envasado', '00000000-0000-0000-0000-0000000078e2', '00000000-0000-0000-0000-0000000000e2', now() - interval '2 hours', null, null, null);

select set_config('t.ids', (select string_agg(id::text, ',' order by empleado_id) from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
-- 1. dos operarias en el mismo pallet abierto
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a1', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 75, null, null)->>'codigo', 'PALLET_SIN_OPERARIA', 'con dos trabajando pide de quién es');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a1', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 75, '00000000-0000-0000-0000-0000000000e1', null)->>'codigo', 'PALLET_SIN_OPERARIA', 'una que no pasó por la orden no puede ser');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a1', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 0, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'DATOS_INVALIDOS', '0 unidades: inválido');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a1', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 75, '00000000-0000-0000-0000-0000000000e2', null)->>'total', '75', 'Rosa agrega 75');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a2', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 28, '00000000-0000-0000-0000-0000000000e5', null)->>'total', '103', 'Inés agrega 28: el pallet queda en 103');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a2', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 28, '00000000-0000-0000-0000-0000000000e5', null)->>'total', '103', 'repetir el mismo envío no duplica');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a2', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 99, '00000000-0000-0000-0000-0000000000e5', null)->>'unidades', '28', 'y devuelve lo que ya estaba guardado');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a3', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e2', 5, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'DATOS_INVALIDOS', 'un abierto de otra orden: inválido');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a3', '00000000-0000-0000-0000-0000000078c3', 'envasado', '00000000-0000-0000-0000-0000000078e3', 5, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'TRANSICION_INVALIDA', 'en cola no se carga');
reset role;
insert into _tap (l) select is((select string_agg(cantidad::int::text, ',' order by cantidad desc) from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is not null and cantidad is not null and empleado_id <> '00000000-0000-0000-0000-0000000000e4'), '75,28', 'cada una con su tramo');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), 2, 'las dos siguen en la orden');
-- cerrar y reabrir el tramo dispararía «quedó libre» (047) en cada carga
insert into _tap (l) select is((select string_agg(id::text, ',' order by empleado_id) from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), current_setting('t.ids'), 'su tramo abierto es el mismo: no parece que quedó libre');
-- 2. a nombre de una que ya salió: los tramos abiertos de las demás no cambian
select set_config('t.ab', (select string_agg(empleado_id::text || desde::text, ',' order by empleado_id) from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a4', '00000000-0000-0000-0000-0000000078c2', 'envasado', '00000000-0000-0000-0000-0000000078e1', 10, '00000000-0000-0000-0000-0000000000e4', null)->>'ok', 'true', 'se carga a nombre de la que ya salió');
insert into _tap (l) select is(produccion.declarar_pallet('envasado', '00000000-0000-0000-0000-0000000078e1', 12, null, '00000000-0000-0000-0000-0000000000e4')->>'ok', 'true', 'también en un pallet cerrado');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and empleado_id = '00000000-0000-0000-0000-0000000000e4' and desde = hasta), 2, 'en tramos instantáneos');
insert into _tap (l) select is((select string_agg(empleado_id::text || desde::text, ',' order by empleado_id) from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), current_setting('t.ab'), 'los tramos abiertos quedan igual');
-- 3. cerrar
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.cerrar_pallet_abierto('00000000-0000-0000-0000-0000000078c1')::text, true);
insert into _tap (l) select is((current_setting('t.r')::jsonb->>'unidades') || ' u · Nº ' || (current_setting('t.r')::jsonb->>'numero'), '103 u · Nº 2', 'al cerrarlo es un pallet de 103');
insert into _tap (l) select is(produccion.cerrar_pallet_abierto('00000000-0000-0000-0000-0000000078c1')->>'id', current_setting('t.r')::jsonb->>'id', 'cerrarlo otra vez devuelve el mismo');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078a5', '00000000-0000-0000-0000-0000000078c1', 'envasado', '00000000-0000-0000-0000-0000000078e1', 5, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'PALLET_CERRADO', 'a uno cerrado no se le agrega');
reset role;
insert into _tap (l) select is((select (empleado_id is null and participacion_id is null and retirado_at is not null)::text from produccion.pallets where id = (current_setting('t.r')::jsonb->>'id')::uuid), 'true', 'sin dueña única y retirado al declararlo');
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios where pallet_id = (current_setting('t.r')::jsonb->>'id')::uuid), 1, 'su etiqueta va a Drive');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and hasta is null), 2, 'el rechazo no tocó los tramos');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.editar_pallet((current_setting('t.r')::jsonb->>'id')::uuid, 90)->>'codigo', 'TRANSICION_INVALIDA', 'el total no se edita');
insert into _tap (l) select is(produccion.adjudicar_pallet((current_setting('t.r')::jsonb->>'id')::uuid, '00000000-0000-0000-0000-0000000000e2')->>'codigo', 'TRANSICION_INVALIDA', 'ni se adjudica');
insert into _tap (l) select is(produccion.editar_aporte('00000000-0000-0000-0000-0000000078a2', 30)->>'ok', 'true', 'se corrige lo que agregó Inés');
reset role;
insert into _tap (l) select is((select unidades from produccion.pallets where id = (current_setting('t.r')::jsonb->>'id')::uuid), 105, 'el pallet pasa a 105');
insert into _tap (l) select is((select cantidad::int from produccion.participaciones p join produccion.pallet_aportes a on a.participacion_id = p.id where a.id = '00000000-0000-0000-0000-0000000078a2'), 30, 'y su tramo a 30');
select set_config('t.tramos', (select string_agg(participacion_id::text, ',') from produccion.pallet_aportes where pallet_abierto_id = '00000000-0000-0000-0000-0000000078c1'), true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_pallet((current_setting('t.r')::jsonb->>'id')::uuid)->>'ok', 'true', 'se borra el pallet');
reset role;
insert into _tap (l) select is((select string_agg(cantidad::int || ' ' || motivo, ',') from produccion.participaciones where id = any (string_to_array(current_setting('t.tramos'), ',')::uuid[])), '0 Pallet borrado,0 Pallet borrado', 'los dos tramos quedan en 0');
insert into _tap (l) select is((select count(*)::int from produccion.pallets_abiertos where id = '00000000-0000-0000-0000-0000000078c1') + (select count(*)::int from produccion.pallet_aportes where pallet_abierto_id = '00000000-0000-0000-0000-0000000078c1'), 0, 'sin restos');
-- 4. borrar el único aporte borra el abierto
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_aporte('00000000-0000-0000-0000-0000000078a4')->>'ok', 'true', 'se borra el único aporte');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.pallets_abiertos where id = '00000000-0000-0000-0000-0000000078c2'), 0, 'y el pallet abierto con él');
-- 5. al finalizar se cierran los que sigan abiertos (V2: una sola operaria)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b1', '00000000-0000-0000-0000-0000000078d1', 'envasado', '00000000-0000-0000-0000-0000000078e2', 40, null, null)->>'empleado_id', '00000000-0000-0000-0000-0000000000e2', 'una sola trabajando: va a ella');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b2', '00000000-0000-0000-0000-0000000078d2', 'envasado', '00000000-0000-0000-0000-0000000078e2', 15, null, null)->>'total', '15', 'otro pallet abierto en la misma orden');
reset role;
update produccion.envasados set estado = 'finalizado', fin = now() where id = '00000000-0000-0000-0000-0000000078e2';
insert into _tap (l) select is((select string_agg(unidades::text, ',' order by unidades desc) || ' · ' || max(numero) from produccion.pallets where entidad_id = '00000000-0000-0000-0000-0000000078e2' and empleado_id = '00000000-0000-0000-0000-0000000000e2'), '40,15 · 2', 'quedan dos pallets cerrados, a nombre de ella');
insert into _tap (l) select is((select count(*)::int from produccion.pallets_abiertos where entidad_id = '00000000-0000-0000-0000-0000000078e2' and pallet_id is null), 0, 'ninguno abierto');
-- cargado con la orden ya finalizada: nadie más lo cerraría
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.f', string_agg(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b9', '00000000-0000-0000-0000-0000000078d9', 'envasado', '00000000-0000-0000-0000-0000000078e2', 7, null, null)->>'ok', ','), true) from generate_series(1, 2);
insert into _tap (l) select is(current_setting('t.f'), 'true,true', 'en una finalizada se carga, y repetirlo da ok');
reset role;
insert into _tap (l) select is((select string_agg(pl.unidades || ' · ' || pl.numero, ',') from produccion.pallets_abiertos a join produccion.pallets pl on pl.id = a.pallet_id where a.id = '00000000-0000-0000-0000-0000000078d9'), '7 · 3', 'y queda cerrado en el momento, una sola vez');
-- 5b. un pallet cerrado con el id del navegador: repetir el envío no duplica
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.c1', produccion.declarar_pallet(p_entidad => 'envasado', p_id => '00000000-0000-0000-0000-0000000078e1', p_unidades => 33, p_empleado => '00000000-0000-0000-0000-0000000000e2', p_pallet => '00000000-0000-0000-0000-0000000078aa')::text, true);
select set_config('t.c2', produccion.declarar_pallet(p_entidad => 'envasado', p_id => '00000000-0000-0000-0000-0000000078e1', p_unidades => 99, p_empleado => '00000000-0000-0000-0000-0000000000e2', p_pallet => '00000000-0000-0000-0000-0000000078aa')::text, true);
insert into _tap (l) select is(current_setting('t.c2')::jsonb, current_setting('t.c1')::jsonb, 'repetir el pallet cerrado devuelve el mismo');
insert into _tap (l) select is(current_setting('t.c2')::jsonb->>'unidades', '33', 'con lo que quedó guardado');
insert into _tap (l) select is(produccion.declarar_pallet(p_entidad => 'envasado', p_id => '00000000-0000-0000-0000-0000000078e2', p_unidades => 33, p_empleado => '00000000-0000-0000-0000-0000000000e2', p_pallet => '00000000-0000-0000-0000-0000000078aa')->>'codigo', 'DATOS_INVALIDOS', 'el id de un pallet de otra orden: inválido');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.participaciones where entidad_id = '00000000-0000-0000-0000-0000000078e1' and cantidad = 33), 1, 'un solo tramo');
insert into _tap (l) select is((select count(*)::int from pg_proc where pronamespace = 'produccion'::regnamespace and proname = 'declarar_pallet'), 1, 'una sola declarar_pallet: la pantalla vieja la sigue encontrando');
-- 6. permisos
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b3', '00000000-0000-0000-0000-0000000078d3', 'envasado', '00000000-0000-0000-0000-0000000078e1', 5, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'NO_AUTORIZADO', 'la encargada sin firmar no carga');
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b3', '00000000-0000-0000-0000-0000000078d3', 'envasado', '00000000-0000-0000-0000-0000000078e1', 5, '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e4')->>'ok', 'true', 'firmando, sí');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.cargar_aporte('00000000-0000-0000-0000-0000000078b4', '00000000-0000-0000-0000-0000000078d3', 'envasado', '00000000-0000-0000-0000-0000000078e1', 5, '00000000-0000-0000-0000-0000000000e2', null)->>'codigo', 'NO_AUTORIZADO', 'la tablet de planta no carga');
insert into _tap (l) select is((select count(*)::int from produccion.pallet_aportes), 0, 'ni lee los aportes');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
