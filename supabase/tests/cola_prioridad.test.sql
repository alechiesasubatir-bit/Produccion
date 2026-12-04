-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Cola con prioridad y orden manual (030).
insert into _tap (l) select plan(19);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- la cola real se aparta (todo se revierte al final): la prueba arranca con la cola vacía
update produccion.fabricaciones set estado = 'cancelada' where estado = 'cola';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1. posición al crear
insert into produccion.fabricaciones (lote, producto_id, litros) values ('030-B1', '00000000-0000-0000-0000-0000000000d1', 100);
insert into _tap (l) select throws_ok(
  $q$insert into produccion.fabricaciones (producto_id, litros, orden_cola) values ('00000000-0000-0000-0000-0000000000d1', 100, -50)$q$,
  '42501', null, 'el cliente no elige la posición');
insert into _tap (l) select throws_ok(
  $q$update produccion.fabricaciones set orden_cola = 1 where lote = '030-B1'$q$,
  '42501', null, 'ni la cambia por update (solo ordenar_cola)');
insert into produccion.fabricaciones (lote, producto_id, litros) values ('030-B2', '00000000-0000-0000-0000-0000000000d1', 100);
insert into _tap (l) select is(
  (select array_agg(lote order by orden_cola) from produccion.fabricaciones where estado = 'cola'),
  array['030-B1', '030-B2'],
  'sin prioridad entra al final');
insert into produccion.fabricaciones (lote, producto_id, litros, prioritaria) values ('030-B3', '00000000-0000-0000-0000-0000000000d1', 100, true);
insert into _tap (l) select is(
  (select lote from produccion.fabricaciones where estado = 'cola' order by orden_cola limit 1),
  '030-B3', 'la prioritaria entra primera');
insert into _tap (l) select is(
  (produccion.crear_fabricacion_formula(
     jsonb_build_object('producto_id', '00000000-0000-0000-0000-0000000000d1', 'litros', 300, 'lote', 'LOTE-030-A',
                        'fecha_formula', '2026-12-01', 'prioritaria', true),
     '[]'::jsonb)->>'ok')::boolean,
  true, 'crear_fabricacion_formula acepta prioritaria');
insert into _tap (l) select is(
  (select lote from produccion.fabricaciones where estado = 'cola' order by orden_cola limit 1),
  'LOTE-030-A', 'la prioritaria desde la fórmula también entra primera');
insert into _tap (l) select is(
  (select prioritaria from produccion.fabricaciones where lote = 'LOTE-030-A'),
  true, 'queda marcada prioritaria');
select produccion.crear_fabricacion_formula(
  jsonb_build_object('producto_id', '00000000-0000-0000-0000-0000000000d1', 'litros', 300, 'lote', 'LOTE-030-B', 'fecha_formula', '2026-12-01'),
  '[]'::jsonb);
insert into _tap (l) select is(
  (select prioritaria from produccion.fabricaciones where lote = 'LOTE-030-B'),
  false, 'sin la clave, la fórmula no es prioritaria');
insert into _tap (l) select is(
  (select lote from produccion.fabricaciones where estado = 'cola' order by orden_cola desc limit 1),
  'LOTE-030-B', 'y entra al final');

-- 2. las vistas
insert into _tap (l) select is(
  (select prioritaria from produccion.v_flujo where id = (select id from produccion.fabricaciones where lote = '030-B3')),
  true, 'v_flujo trae prioritaria');
insert into _tap (l) select ok(
  (select orden_cola is not null from produccion.v_flujo where id = (select id from produccion.fabricaciones where lote = '030-B3')),
  'v_flujo trae orden_cola');

-- 3. ordenar_cola: permisos
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.ordenar_cola(array[(select id from produccion.fabricaciones where lote = '030-B1')])->>'codigo',
  'NO_AUTORIZADO', 'la encargada no reordena la cola');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.ordenar_cola(array[(select id from produccion.fabricaciones where lote = '030-B1')])->>'codigo',
  'NO_AUTORIZADO', 'la tablet no reordena la cola');

-- 4. ordenar_cola desde el panel
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  produccion.ordenar_cola(array[(select id from produccion.fabricaciones where lote = '030-B1'), (select id from produccion.fabricaciones where lote = '030-B2')])->>'codigo',
  'COLA_CAMBIO', 'si falta alguna de la cola: COLA_CAMBIO');
insert into _tap (l) select is(
  produccion.ordenar_cola((select array_agg(id) || (select id from produccion.fabricaciones where lote = '030-B1') from produccion.fabricaciones where estado = 'cola'))->>'codigo',
  'COLA_CAMBIO', 'un id repetido: COLA_CAMBIO');
insert into _tap (l) select is(
  (produccion.ordenar_cola((select array_agg(id order by orden_cola desc) from produccion.fabricaciones where estado = 'cola'))->>'ok')::boolean,
  true, 'el panel invierte la cola');
insert into _tap (l) select is(
  (select lote from produccion.v_flujo where entidad = 'fabricacion' and estado = 'cola' order by orden_cola limit 1),
  'LOTE-030-B', 'la última quedó primera');
insert into _tap (l) select is(
  (select count(*)::int from produccion.eventos
   where entidad = 'fabricacion' and accion = 'editar'
     and entidad_id in (select id from produccion.fabricaciones where estado = 'cola')),
  0, 'reordenar no deja eventos de edición');
reset role;

-- 5. la tablet ve el orden
update produccion.fabricaciones set tanque_id = '00000000-0000-0000-0000-0000000000c1' where id = (select id from produccion.fabricaciones where lote = '030-B3');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select prioritaria from produccion.v_tareas where id = (select id from produccion.fabricaciones where lote = '030-B3')),
  true, 'v_tareas trae prioritaria (y orden_cola) para la tablet');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
