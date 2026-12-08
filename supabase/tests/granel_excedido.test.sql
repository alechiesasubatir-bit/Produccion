-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Envasados que se pasan del granel (036): no se inician, alerta granel_excedido, borrar los en cola.
insert into _tap (l) select plan(35);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- Operarias libres extra (una operaria no puede estar en dos envasados a la vez).
insert into core.funcionarios (id, nombre, cedula, fecha_ingreso, cargo, sector, tipo_contrato, estado) values
  ('00000000-0000-0000-0000-0000000036e1', 'Op Uno',  'TEST-36-1', current_date, 'Operaria', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000036e2', 'Op Dos',  'TEST-36-2', current_date, 'Operaria', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000036e3', 'Op Tres', 'TEST-36-3', current_date, 'Operaria', 'Producción', 'indefinido', 'activo'),
  ('00000000-0000-0000-0000-0000000036e4', 'Op Cuatro', 'TEST-36-4', current_date, 'Operaria', 'Producción', 'indefinido', 'activo');
insert into produccion.operarias (empleado_id, categoria, color_avatar, rol) values
  ('00000000-0000-0000-0000-0000000036e1', 'A', '#111111', 'operaria'),
  ('00000000-0000-0000-0000-0000000036e2', 'A', '#222222', 'operaria'),
  ('00000000-0000-0000-0000-0000000036e3', 'A', '#333333', 'operaria'),
  ('00000000-0000-0000-0000-0000000036e4', 'A', '#444444', 'operaria');

insert into produccion.productos (id, nombre, color, tipo, vida_util_meses) values
  ('00000000-0000-0000-0000-0000000036d2', 'Polvo-test', '#999999', 'polvo', 24);
insert into produccion.presentaciones (id, nombre, litros_equiv) values
  ('00000000-0000-0000-0000-0000000036f2', '1kg-test', 1);

insert into produccion.tanques (id, codigo, capacidad_l, orden)
select ('00000000-0000-0000-0000-00000000360' || i)::uuid, 'T-36-' || i, 2000, 100 + i from generate_series(1, 8) i;
-- b1 exacto · b2 corto · b3 se pasa · b4/b5 para mover · b6 partes · b7 polvo · b8 borrar
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin)
select ('00000000-0000-0000-0000-0000000036b' || i)::uuid, ('00000000-0000-0000-0000-00000000360' || i)::uuid,
       case when i = 7 then '00000000-0000-0000-0000-0000000036d2'::uuid else '00000000-0000-0000-0000-0000000000d1'::uuid end,
       case when i = 7 then 50 else 100 end, 'L36-' || i, 'para_envasar', now() - interval '2 hours', now() - interval '1 hour'
from generate_series(1, 8) i;

insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, created_at) values
  ('00000000-0000-0000-0000-0000000036a1', '00000000-0000-0000-0000-0000000036b1', '00000000-0000-0000-0000-0000000000f1', 20, now()),
  ('00000000-0000-0000-0000-0000000036a2', '00000000-0000-0000-0000-0000000036b2', '00000000-0000-0000-0000-0000000000f1', 10, now()),
  ('00000000-0000-0000-0000-0000000036a3', '00000000-0000-0000-0000-0000000036b3', '00000000-0000-0000-0000-0000000000f1', 21, now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- 1-3. exacto y corto inician; pasado no
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000036a1', 'iniciar',
  '00000000-0000-0000-0000-0000000036e1')->>'ok')::boolean, true, 'exacto (100 = 100) inicia');
insert into _tap (l) select is((produccion.accion('envasado', '00000000-0000-0000-0000-0000000036a2', 'iniciar',
  '00000000-0000-0000-0000-0000000036e2')->>'ok')::boolean, true, 'corto (50 < 100) inicia');
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-0000000036a3', 'iniciar',
  '00000000-0000-0000-0000-0000000036e3')->>'codigo', 'GRANEL_EXCEDIDO', 'pasado (105 > 100) no inicia');
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-0000000036a3', 'iniciar',
  '00000000-0000-0000-0000-0000000036e3')->>'detalle', 'suman 105 L y el granel es 100 L', 'detalle con las cantidades');
insert into _tap (l) select is((select estado from produccion.envasados where id = '00000000-0000-0000-0000-0000000036a3'),
  'cola', 'y sigue en cola');
reset role;

insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad = 'fabricacion' and entidad_id = '00000000-0000-0000-0000-0000000036b3'), 1, 'hay alerta en la fabricación');
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b3'),
  'Los envasados del lote L36-3 (Lavandina-test) suman 105 L y el granel es 100 L.', 'texto de la alerta');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id in ('00000000-0000-0000-0000-0000000036b1', '00000000-0000-0000-0000-0000000036b2')), 0, 'exacto y corto sin alerta');

-- 4. corregir la cantidad
update produccion.envasados set cantidad = 20 where id = '00000000-0000-0000-0000-0000000036a3';
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b3'), 0, 'corregida la cantidad, la alerta se va');
update produccion.envasados set cantidad = 22 where id = '00000000-0000-0000-0000-0000000036a3';
insert into _tap (l) select is((select texto from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b3'),
  'Los envasados del lote L36-3 (Lavandina-test) suman 110 L y el granel es 100 L.', 'y vuelve con el total nuevo');
update produccion.fabricaciones set litros = 110 where id = '00000000-0000-0000-0000-0000000036b3';
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b3'), 0, 'subir los litros de la fabricación la resuelve');
update produccion.fabricaciones set litros = 100 where id = '00000000-0000-0000-0000-0000000036b3';
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b3'), 1, 'bajarlos la vuelve a crear');

-- 5. cancelar uno del grupo
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036a4', '00000000-0000-0000-0000-0000000036b4', '00000000-0000-0000-0000-0000000000f1', 12),
  ('00000000-0000-0000-0000-0000000036a5', '00000000-0000-0000-0000-0000000036b4', '00000000-0000-0000-0000-0000000000f1', 12);
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b4'), 1, 'dos envasados que juntos se pasan: alerta');
update produccion.envasados set estado = 'cancelado' where id = '00000000-0000-0000-0000-0000000036a5';
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b4'), 0, 'cancelar uno la resuelve');

-- 6. mover un envasado a otra fabricación
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036a6', '00000000-0000-0000-0000-0000000036b4', '00000000-0000-0000-0000-0000000000f1', 12),
  ('00000000-0000-0000-0000-0000000036a7', '00000000-0000-0000-0000-0000000036b5', '00000000-0000-0000-0000-0000000000f1', 15);
update produccion.envasados set fabricacion_id = '00000000-0000-0000-0000-0000000036b5'
where id = '00000000-0000-0000-0000-0000000036a6';
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b4'), 0, 'la de origen queda sin alerta');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b5'), 1, 'la de destino (135 > 100) con alerta');

-- 7. una parte anterior finalizada cuenta
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000036a8', '00000000-0000-0000-0000-0000000036b6', '00000000-0000-0000-0000-0000000000f1', 15,
   'finalizado', now() - interval '1 hour', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036a9', '00000000-0000-0000-0000-0000000036b6', '00000000-0000-0000-0000-0000000000f1', 6);
set local role authenticated;
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-0000000036a9', 'iniciar',
  '00000000-0000-0000-0000-0000000036e3')->>'codigo', 'GRANEL_EXCEDIDO', 'la parte finalizada cuenta (75 + 30 > 100)');
reset role;

-- 8. polvo en kg
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036aa', '00000000-0000-0000-0000-0000000036b7', '00000000-0000-0000-0000-0000000036f2', 60);
set local role authenticated;
insert into _tap (l) select is(produccion.accion('envasado', '00000000-0000-0000-0000-0000000036aa', 'iniciar',
  '00000000-0000-0000-0000-0000000036e3')->>'detalle', 'suman 60 kg y el granel es 50 kg', 'polvo en kg');
reset role;

-- 9. granel de stock sin fabricación
insert into produccion.envasados (id, granel_id, presentacion_id, cantidad, lote, litros_granel, created_at) values
  ('00000000-0000-0000-0000-0000000036c1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 12, 'ST36', 100, now() - interval '1 minute'),
  ('00000000-0000-0000-0000-0000000036c2', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 12, 'ST36', 100, now());
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad = 'envasado' and entidad_id = '00000000-0000-0000-0000-0000000036c1'), 1, 'stock: alerta en el más antiguo');
insert into produccion.envasados (id, granel_id, presentacion_id, cantidad, lote) values
  ('00000000-0000-0000-0000-0000000036c3', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 50, 'ST36-B'),
  ('00000000-0000-0000-0000-0000000036c4', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 50, 'ST36-B');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id in ('00000000-0000-0000-0000-0000000036c3', '00000000-0000-0000-0000-0000000036c4')), 0, 'stock sin litros_granel: no se controla');

-- 9b. stock con una parte de otro día ya terminada: la alerta cuelga del abierto (el que está en el Flujo)
insert into produccion.envasados (id, granel_id, presentacion_id, cantidad, lote, litros_granel, estado, inicio, fin, created_at) values
  ('00000000-0000-0000-0000-0000000036c5', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 12, 'ST36-C', 100,
   'finalizado', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days');
insert into produccion.envasados (id, granel_id, presentacion_id, cantidad, lote, litros_granel) values
  ('00000000-0000-0000-0000-0000000036c6', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 10, 'ST36-C', 100);
insert into _tap (l) select is((select array_agg(entidad_id::text) from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id in ('00000000-0000-0000-0000-0000000036c5', '00000000-0000-0000-0000-0000000036c6')),
  array['00000000-0000-0000-0000-0000000036c6'], 'stock: la alerta va en el envasado abierto, no en el terminado');

-- 10-11. borrar como panel
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio) values
  ('00000000-0000-0000-0000-0000000036d1', '00000000-0000-0000-0000-0000000036b8', '00000000-0000-0000-0000-0000000000f1', 10, 'activo', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036d3', '00000000-0000-0000-0000-0000000036b8', '00000000-0000-0000-0000-0000000000f1', 10),
  ('00000000-0000-0000-0000-0000000036d4', '00000000-0000-0000-0000-0000000036b8', '00000000-0000-0000-0000-0000000000f1', 5);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000036b8')->>'codigo',
  'NO_AUTORIZADO', 'la tablet de planta no borra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is(produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000036b8')->>'codigo',
  'NO_AUTORIZADO', 'la encargada sin p_registra no borra');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000036b8')->>'borrados')::int,
  2, 'el panel borra los 2 en cola');
insert into _tap (l) select is(produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000036b8')->>'codigo',
  'SIN_EXCESO', 'la segunda vez: ya está corregido');
reset role;
insert into _tap (l) select is((select array_agg(id::text order by id) from produccion.envasados
  where fabricacion_id = '00000000-0000-0000-0000-0000000036b8'), array['00000000-0000-0000-0000-0000000036d1'], 'el iniciado queda');
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b8'), 0, 'la alerta se va');
insert into _tap (l) select is((select count(*)::int from produccion.eventos where entidad = 'envasado'
  and entidad_id in ('00000000-0000-0000-0000-0000000036d3', '00000000-0000-0000-0000-0000000036d4')), 0, 'sin eventos huérfanos');
insert into _tap (l) select is((select datos->>'motivo' from produccion.eventos where entidad = 'fabricacion'
  and entidad_id = '00000000-0000-0000-0000-0000000036b8' and accion = 'editar'), 'granel_excedido', 'queda el rastro en la fabricación');
insert into _tap (l) select is((select jsonb_array_length(datos->'envasados_borrados') from produccion.eventos where entidad = 'fabricacion'
  and entidad_id = '00000000-0000-0000-0000-0000000036b8' and accion = 'editar'), 2, 'con la lista de lo borrado');

-- 12. borrar como encargada (grupo de stock, por envasado)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
insert into _tap (l) select is((produccion.borrar_envasados_excedidos('envasado', '00000000-0000-0000-0000-0000000036c2',
  '00000000-0000-0000-0000-0000000000e4')->>'borrados')::int, 2, 'la encargada con p_registra borra el grupo de stock');
reset role;
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido' and entidad = 'envasado'
  and entidad_id in ('00000000-0000-0000-0000-0000000036c1', '00000000-0000-0000-0000-0000000036c2')), 0, 'sin alerta de stock');
set local role authenticated;
insert into _tap (l) select is((produccion.borrar_envasados_excedidos('fabricacion', '00000000-0000-0000-0000-0000000036b5',
  '00000000-0000-0000-0000-0000000000e4')->>'borrados')::int, 2, 'la encargada borra en una fabricación');
reset role;
insert into _tap (l) select is((select empleado_id::text from produccion.eventos where entidad = 'fabricacion'
  and entidad_id = '00000000-0000-0000-0000-0000000036b5' and accion = 'editar'), '00000000-0000-0000-0000-0000000000e4', 'el evento lleva a la encargada');

-- 14. con Pausa General abierta la alerta se crea igual
insert into produccion.pausas_generales (iniciada_por) values ('00000000-0000-0000-0000-0000000000a1');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad) values
  ('00000000-0000-0000-0000-0000000036e9', '00000000-0000-0000-0000-0000000036b2', '00000000-0000-0000-0000-0000000000f1', 11);
insert into _tap (l) select is((select count(*)::int from produccion.alertas where tipo = 'granel_excedido'
  and entidad_id = '00000000-0000-0000-0000-0000000036b2'), 1, 'con Pausa General la alerta aparece igual');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
