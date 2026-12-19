-- Ejecutar: begin; + 060 + _fixtures.sql + este archivo (execute_sql no soporta \i). 053–059 ya están aplicadas
-- (antes de aplicar la 059: begin; + 059 + 060 + …).
-- 059: el etiquetado en cola sigue la presentación y el borrado de su orden; cancelar un etiquetado (panel).
-- Envasados EA, EB, EC, ED (con etiqueta) y fraccionado FA; sus etiquetados nacen solos (055).
insert into _tap (l) select plan(22);

insert into produccion.presentaciones (id, nombre, litros_equiv) values
  ('00000000-0000-0000-0000-0000000059f2', '1L-test', 1);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000059b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L59', 'para_envasar', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000059ea', '00000000-0000-0000-0000-0000000059b1', '00000000-0000-0000-0000-0000000000f1', 100, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000059eb', '00000000-0000-0000-0000-0000000059b1', '00000000-0000-0000-0000-0000000000f1', 50,  '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000059ec', '00000000-0000-0000-0000-0000000059b1', '00000000-0000-0000-0000-0000000000f1', 20,  '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000059ed', '00000000-0000-0000-0000-0000000059b1', '00000000-0000-0000-0000-0000000000f1', 10,  '00000000-0000-0000-0000-0000000000e7', 'cola');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000059fa', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 8,
   '00000000-0000-0000-0000-0000000000e7', 'cola');

create temp table _et as
  select origen_id, id from produccion.etiquetados where origen_id::text like '00000000-0000-0000-0000-000000005%';
create temp table _r (k text, j jsonb);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;
insert into _tap (l) select is((select count(*)::int from _et), 5, 'cada orden con etiqueta tiene su etiquetado');

-- 1. presentación: en cola se copia; en marcha no
update produccion.envasados set presentacion_id = '00000000-0000-0000-0000-0000000059f2' where id = '00000000-0000-0000-0000-0000000059ea';
insert into _tap (l) select is((select presentacion_id::text from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ea')),
  '00000000-0000-0000-0000-0000000059f2', 'presentación cambiada con el etiquetado en cola: se copia');
insert into _tap (l) select is((select cantidad from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ea')), 100, 'la cantidad no cambia');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _r select 'iniciar', produccion.accion('etiquetado', (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb'),
  'iniciar', '00000000-0000-0000-0000-0000000000e2');
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'iniciar'), true, 'el panel inicia el etiquetado de EB');
update produccion.envasados set presentacion_id = '00000000-0000-0000-0000-0000000059f2' where id = '00000000-0000-0000-0000-0000000059eb';
insert into _tap (l) select is((select presentacion_id::text from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb')),
  '00000000-0000-0000-0000-0000000000f1', 'con el etiquetado activo la presentación no cambia');

-- 2. borrar la orden: el etiquetado en cola se cancela; el activo sigue
delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000059ea';
insert into _tap (l) select is((select estado || '|' || (fin is not null) from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ea')),
  'cancelado|true', 'envasado borrado: su etiquetado en cola queda cancelado con fin');
insert into _tap (l) select is((select count(*)::int from produccion.eventos where entidad = 'etiquetado' and accion = 'cancelar'
  and entidad_id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ea')), 1, 'con su evento cancelar');
-- (060) con el etiquetado en marcha la orden no se borra
insert into _tap (l) select throws_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000059eb'$$,
  'PC001', 'ETIQUETADO_EN_CURSO', 'envasado con el etiquetado activo: no se borra (060)');
-- un etiquetado huérfano de antes de la 060: se borra la orden salteando el bloqueo (sin DDL: el etiquetado
-- pasa un momento por 'finalizado', que no lo frena ni lo cancela, y vuelve a 'activo')
update produccion.etiquetados set estado = 'finalizado'
where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb');
delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000059eb';
update produccion.etiquetados set estado = 'activo'
where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb');
insert into _tap (l) select is((select estado from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb')),
  'activo', 'envasado borrado: el etiquetado ya activo sigue activo');
delete from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000059fa';
insert into _tap (l) select is((select estado from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059fa')),
  'cancelado', 'fraccionado borrado: su etiquetado en cola queda cancelado');
insert into _tap (l) select has_trigger('produccion', 'envasados', 'etiquetado_sigue_borrado', 'trigger de borrado en envasados');

-- 3. el cajón «Etiquetas» (v_etiquetados) sigue listando el activo aunque su orden ya no exista
insert into _tap (l) select is((select estado || '|' || coalesce(producto, '-') from produccion.v_etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb')),
  'activo|-', 'v_etiquetados lista el etiquetado activo sin orden de origen');

-- 4. cancelar un etiquetado: solo el panel
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _r select 'espera', produccion.asignar_en_espera('etiquetado', (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ec'),
  array['00000000-0000-0000-0000-0000000000e5']::uuid[]);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _r select 'enc', produccion.accion('etiquetado', (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ec'),
  'cancelar', '00000000-0000-0000-0000-0000000000e5', null, null, '00000000-0000-0000-0000-0000000000e4');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _r select 'cola', produccion.accion('etiquetado', (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ec'), 'cancelar');
insert into _r select 'activo', produccion.accion('etiquetado', (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb'), 'cancelar');
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'espera'), true, 'Inés queda en espera del etiquetado de EC');
insert into _tap (l) select isnt((select (j->>'ok')::boolean from _r where k = 'enc'), true, 'la encargada no cancela un etiquetado');
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'cola'), true, 'el panel cancela un etiquetado en cola');
insert into _tap (l) select is((select estado || '|' || (fin is not null) from produccion.etiquetados
  where id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ec')), 'cancelado|true', 'queda cancelado con fin');
insert into _tap (l) select is((select count(*)::int from produccion.asignaciones
  where entidad = 'etiquetado' and entidad_id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059ec')),
  0, 'cancelarlo libera las que esperaban');
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'activo'), true, 'el panel cancela el etiquetado activo huérfano');
insert into _tap (l) select is((select count(*)::int from produccion.participaciones
  where entidad = 'etiquetado' and entidad_id = (select id from _et where origen_id = '00000000-0000-0000-0000-0000000059eb') and hasta is null),
  0, 'cancelar el activo cierra las participaciones');
insert into _tap (l) select is((select count(*)::int from produccion.v_etiquetados
  where id in (select id from _et where origen_id in ('00000000-0000-0000-0000-0000000059eb', '00000000-0000-0000-0000-0000000059ec'))),
  0, 'los cancelados salen del cajón');

-- 5. borrar_envasados_excedidos (030): 150 L pedidos sobre 100 L fabricados; el etiquetado en cola se cancela
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000059c9', 'T-59', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000059b2', '00000000-0000-0000-0000-0000000059c9', '00000000-0000-0000-0000-0000000000d1', 100, 'L59G', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000059ee', '00000000-0000-0000-0000-0000000059b2', '00000000-0000-0000-0000-0000000000f1', 30, '00000000-0000-0000-0000-0000000000e7', 'cola');
set local role authenticated;
insert into _r select 'excedidos', produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000059b2');
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'excedidos'), true, 'borrar_envasados_excedidos: ok');
insert into _tap (l) select is((select string_agg(estado, ',') from produccion.etiquetados
  where origen_id = '00000000-0000-0000-0000-0000000059ee'), 'cancelado', 'su etiquetado en cola queda cancelado');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
