-- Ejecutar: begin; + 053 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Etiquetado como orden propia (053): tabla, entidad compartida, RLS y evento genérico.
insert into _tap (l) select plan(7);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into _tap (l) select has_table('produccion', 'etiquetados', 'existe produccion.etiquetados');

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000053b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L53-1', 'en_control', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000053e1', '00000000-0000-0000-0000-0000000053b1', '00000000-0000-0000-0000-0000000000f1', 10, 'finalizado');

insert into _tap (l) select lives_ok($$
  insert into produccion.etiquetados (id, origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad)
  values ('00000000-0000-0000-0000-0000000053c1', 'envasado', '00000000-0000-0000-0000-0000000053e1',
          '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10)
$$, 'se inserta un etiquetado');

insert into _tap (l) select lives_ok($$
  do $b$ begin
    insert into produccion.participaciones (entidad, entidad_id, empleado_id)
      values ('etiquetado', '00000000-0000-0000-0000-0000000053c1', '00000000-0000-0000-0000-0000000000e2');
    insert into produccion.eventos (entidad, entidad_id, accion) values ('etiquetado', '00000000-0000-0000-0000-0000000053c1', 'iniciar');
    insert into produccion.alertas (entidad, entidad_id, tipo, texto) values ('etiquetado', '00000000-0000-0000-0000-0000000053c1', 'sin_operaria', 'x');
    insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values ('etiquetado', '00000000-0000-0000-0000-0000000053c1', '00000000-0000-0000-0000-0000000000e2');
    insert into produccion.pausas_generales (id, iniciada_por) values ('00000000-0000-0000-0000-0000000053d1', '00000000-0000-0000-0000-0000000000a1');
    insert into produccion.pausa_general_ordenes (pausa_id, entidad, entidad_id, estaba) values ('00000000-0000-0000-0000-0000000053d1', 'etiquetado', '00000000-0000-0000-0000-0000000053c1', 'en_curso');
  end $b$
$$, 'etiquetado es entidad válida en participaciones, eventos, alertas, asignaciones y pausa_general_ordenes');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados where id = '00000000-0000-0000-0000-0000000053c1'), 1, 'el panel lee los etiquetados');
insert into _tap (l) select throws_ok($$ insert into produccion.etiquetados (origen_entidad, origen_id, etiqueta_id, cantidad)
  values ('envasado', '00000000-0000-0000-0000-0000000053e1', '00000000-0000-0000-0000-0000000000e7', 1) $$,
  '42501', null, 'insert directo del panel: sin permiso (solo por RPC)');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados), 0, 'la planta no lee los etiquetados (RLS)');
reset role;

update produccion.etiquetados set cantidad = 12 where id = '00000000-0000-0000-0000-0000000053c1';
insert into _tap (l) select is((select count(*)::int from produccion.eventos
  where entidad = 'etiquetado' and entidad_id = '00000000-0000-0000-0000-0000000053c1' and accion = 'editar'), 1,
  'editar un dato genera el evento editar del trigger genérico');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
