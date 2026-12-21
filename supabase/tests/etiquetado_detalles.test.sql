-- Ejecutar: begin; + 060 + _fixtures.sql + este archivo (execute_sql no soporta \i). 053–059 ya están aplicadas.
-- 060: no se borra la orden con su etiquetado en curso; el etiquetado cerrado no deja alertas abiertas;
-- la orden que cancela su etiquetado deja un solo evento 'cancelar'.
insert into _tap (l) select plan(21);

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L60', 'para_envasar', now() - interval '2 hours', now());
-- A1 activo, A2 cola, A4 cola (quedó libre real), A5 cola (alertas sueltas), A6 pausado; C1 sin etiqueta
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000060a1', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000060a2', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000060a4', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000060a5', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000060a6', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, '00000000-0000-0000-0000-0000000000e7', 'cola'),
  ('00000000-0000-0000-0000-0000000060c1', '00000000-0000-0000-0000-0000000060b1', '00000000-0000-0000-0000-0000000000f1', 10, null, 'cola');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000060f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 8,
   '00000000-0000-0000-0000-0000000000e7', 'cola');

create temp table _et as
  select origen_id, id from produccion.etiquetados where origen_id::text like '00000000-0000-0000-0000-000000006%';
create temp table _r (k text, j jsonb);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;
create function pg_temp._etq(p_origen text) returns uuid language sql as $$
  select id from _et where origen_id = ('00000000-0000-0000-0000-0000000060' || p_origen)::uuid $$;
create function pg_temp._eventos(p_origen text, p_accion text) returns int language sql as $$
  select count(*)::int from produccion.eventos where entidad = 'etiquetado' and entidad_id = pg_temp._etq(p_origen) and accion = p_accion $$;
create function pg_temp._alertas(p_origen text) returns int language sql as $$
  select count(*)::int from produccion.alertas where entidad = 'etiquetado' and entidad_id = pg_temp._etq(p_origen) $$;
insert into _tap (l) select is((select count(*)::int from _et), 7, 'cada orden tiene su etiquetado, también la que no trae etiqueta (062)');

-- 1. borrar la orden con el etiquetado en curso ------------------------------------------------------------
update produccion.etiquetados set estado = 'activo', inicio = now() where id = pg_temp._etq('a1');
update produccion.etiquetados set estado = 'activo', inicio = now() where id = pg_temp._etq('f1');
insert into _tap (l) select throws_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a1'$$,
  'PC001', 'ETIQUETADO_EN_CURSO', 'envasado con el etiquetado activo: no se borra');
update produccion.etiquetados set estado = 'pausado' where id = pg_temp._etq('a1');
insert into _tap (l) select throws_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a1'$$,
  'PC001', 'ETIQUETADO_EN_CURSO', 'envasado con el etiquetado pausado: no se borra');
insert into _tap (l) select throws_ok($$delete from produccion.fraccionados where id = '00000000-0000-0000-0000-0000000060f1'$$,
  'PC001', 'ETIQUETADO_EN_CURSO', 'fraccionado con el etiquetado activo: no se borra');
-- el borrado directo del panel (PostgREST, rol authenticated) también
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select throws_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a1'$$,
  'PC001', 'ETIQUETADO_EN_CURSO', 'desde el panel: ETIQUETADO_EN_CURSO');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a1'),
  1, 'el envasado sigue');
insert into _tap (l) select lives_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a2'$$,
  'con el etiquetado en cola se borra');
insert into _tap (l) select is((select estado from produccion.etiquetados where id = pg_temp._etq('a2')),
  'cancelado', 'y su etiquetado queda cancelado (059)');
insert into _tap (l) select is(pg_temp._eventos('a2', 'cancelar'), 1, 'con un solo evento cancelar');
update produccion.etiquetados set estado = 'cancelado', fin = now() where id = pg_temp._etq('a1');
insert into _tap (l) select lives_ok($$delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a1'$$,
  'con el etiquetado ya cancelado se borra');

-- borrar_envasados_excedidos: 150 L pedidos sobre 100 L; el envasado sin iniciar tiene su etiquetado en marcha
insert into produccion.tanques (id, codigo, capacidad_l, orden) values ('00000000-0000-0000-0000-0000000060c9', 'T-60', 2000, 2);
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000060b2', '00000000-0000-0000-0000-0000000060c9', '00000000-0000-0000-0000-0000000000d1', 100, 'L60G', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, estado) values
  ('00000000-0000-0000-0000-0000000060e1', '00000000-0000-0000-0000-0000000060b2', '00000000-0000-0000-0000-0000000000f1', 30, '00000000-0000-0000-0000-0000000000e7', 'cola');
update produccion.etiquetados set estado = 'activo', inicio = now()
where origen_entidad = 'envasado' and origen_id = '00000000-0000-0000-0000-0000000060e1';
set local role authenticated;
insert into _r select 'excedidos', produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000060b2');
reset role;
insert into _tap (l) select is((select j->>'codigo' from _r where k = 'excedidos'), 'ETIQUETADO_EN_CURSO',
  'borrar_envasados_excedidos con un etiquetado en marcha: ETIQUETADO_EN_CURSO');
insert into _tap (l) select is((select count(*)::int from produccion.envasados where id = '00000000-0000-0000-0000-0000000060e1'),
  1, 'y no borra nada');

-- 3 y 4. el etiquetado cerrado no deja alertas; un solo evento cancelar --------------------------------------
-- A4: Inés espera el etiquetado de A4 mientras envasa C1; al salir de C1 queda libre (alerta real)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _r select 'iniC1', produccion.accion('envasado', '00000000-0000-0000-0000-0000000060c1', 'iniciar', '00000000-0000-0000-0000-0000000000e5');
insert into _r select 'sumC1', produccion.accion('envasado', '00000000-0000-0000-0000-0000000060c1', 'sumarse', '00000000-0000-0000-0000-0000000000e2');
insert into _r select 'espA4', produccion.asignar_en_espera('etiquetado', pg_temp._etq('a4'), array['00000000-0000-0000-0000-0000000000e5']::uuid[]);
insert into _r select 'salC1', produccion.accion('envasado', '00000000-0000-0000-0000-0000000060c1', 'salir', '00000000-0000-0000-0000-0000000000e5', null,
  '[{"empleado_id":"00000000-0000-0000-0000-0000000000e5","cantidad":5,"unidad":"u"}]');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'operaria_libre' and entidad_id = pg_temp._etq('a4')),
  1, 'Inés quedó libre: alerta operaria_libre en el etiquetado de A4');
update produccion.envasados set estado = 'cancelado', fin = now() where id = '00000000-0000-0000-0000-0000000060a4';
insert into _tap (l) select is(pg_temp._alertas('a4'), 0, 'orden cancelada: el etiquetado cancelado no deja su alerta «quedó libre»');
insert into _tap (l) select is(pg_temp._eventos('a4', 'cancelar'), 1, 'orden cancelada: un solo evento cancelar del etiquetado');
insert into _tap (l) select is(pg_temp._eventos('a4', 'editar'), 0, 'y ningún editar');

-- A5: alertas que quedaron sin asignadas (ninguna las borraría): al borrar la orden se van igual
insert into produccion.alertas (tipo, entidad, entidad_id, texto) values
  ('operaria_libre', 'etiquetado', pg_temp._etq('a5'), 'Inés Gil quedó libre: puede iniciar Etiquetado.'),
  ('sin_operaria', 'etiquetado', pg_temp._etq('a5'), 'Etiquetado quedó sin terminar.');
delete from produccion.envasados where id = '00000000-0000-0000-0000-0000000060a5';
insert into _tap (l) select is(pg_temp._alertas('a5'), 0, 'orden borrada: el etiquetado cancelado no deja alertas');
insert into _tap (l) select is(pg_temp._eventos('a5', 'cancelar'), 1, 'orden borrada: un solo evento cancelar');

-- A6: pausado y sin nadie (sin_operaria) con alguien esperando (operaria_libre): el panel lo cancela
update produccion.etiquetados set estado = 'pausado', inicio = now() where id = pg_temp._etq('a6');
insert into produccion.alertas (tipo, entidad, entidad_id, texto) values
  ('operaria_libre', 'etiquetado', pg_temp._etq('a6'), 'Rosa Díaz quedó libre: puede sumarse a Etiquetado.'),
  ('sin_operaria', 'etiquetado', pg_temp._etq('a6'), 'Etiquetado quedó sin terminar: asigná a alguien para que siga.');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _r select 'cancA6', produccion.accion('etiquetado', pg_temp._etq('a6'), 'cancelar');
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r where k = 'cancA6'), true, 'el panel cancela el etiquetado pausado');
insert into _tap (l) select is(pg_temp._alertas('a6'), 0, 'cancelado por accion(): sin alertas abiertas');
insert into _tap (l) select is(pg_temp._eventos('a6', 'cancelar'), 1, 'cancelado por accion(): un solo evento cancelar');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
