-- Ejecutar: begin; + 062 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Todo envasado y fraccionado lleva su etiquetado, sin etiqueta elegida (062).
insert into _tap (l) select plan(11);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L62', 'para_envasar', now() - interval '2 hours', now());

-- 1. envasado sin etiqueta
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000062e1', '00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000f1', 120, 'cola');
insert into _tap (l) select is((select count(*)::int || '|' || min(estado) || '|' || min(cantidad) || '|' || bool_and(etiqueta_id is null)
  from produccion.etiquetados where origen_entidad = 'envasado' and origen_id = '00000000-0000-0000-0000-0000000062e1'),
  '1|cola|120|true', 'envasado sin etiqueta: 1 etiquetado en cola, 120 u, sin etiqueta');

-- 2. fraccionado sin etiqueta
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000062f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 8, 'cola');
insert into _tap (l) select is((select count(*)::int || '|' || min(cantidad) from produccion.etiquetados
  where origen_entidad = 'fraccionado' and origen_id = '00000000-0000-0000-0000-0000000062f1'), '1|8', 'fraccionado sin etiqueta: 1 etiquetado');

-- 3. (cantidad 0 no se puede cargar: check cantidad > 0 en las tablas)

-- 4. por la RPC del panel, sin etiqueta
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
create temp table _r62 as select produccion.crear_envasado_documento(jsonb_build_object(
  'fabricacion_id', '00000000-0000-0000-0000-0000000062b1', 'granel_id', '00000000-0000-0000-0000-0000000000d1',
  'presentacion_id', '00000000-0000-0000-0000-0000000000f1', 'cantidad', 30)) as j;
grant all on _r62 to public;
reset role;
insert into _tap (l) select is((select (j->>'ok')::boolean from _r62), true, 'crear_envasado_documento sin etiqueta ok');
insert into _tap (l) select is((select count(*)::int from produccion.etiquetados where origen_id = (select (j->>'id')::uuid from _r62)),
  1, 'la RPC sin etiqueta deja 1 etiquetado');

-- 5. vistas
insert into _tap (l) select is((select etiqueta from produccion.v_etiquetados
  where origen_id = '00000000-0000-0000-0000-0000000062e1'), 'Lavandina-test · 5L-test', 'v_etiquetados: sin etiqueta muestra producto · presentación');
update produccion.etiquetados set estado = 'finalizado', inicio = now() - interval '1 hour', fin = now()
  where origen_id = '00000000-0000-0000-0000-0000000062f1';
insert into _tap (l) select is((select count(*)::int from produccion.v_historial h
  where h.entidad = 'etiquetado' and h.id = (select id from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000062f1')),
  1, 'v_historial trae el etiquetado sin etiqueta');

-- 6. relleno de órdenes abiertas
alter table produccion.envasados disable trigger etiquetado_desde_orden;
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000062a1', '00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000f1', 40, 'cola', null, null),
  ('00000000-0000-0000-0000-0000000062a2', '00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000f1', 50, 'activo', now() - interval '10 minutes', null),
  ('00000000-0000-0000-0000-0000000062a3', '00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000f1', 60, 'finalizado', now() - interval '1 hour', now()),
  ('00000000-0000-0000-0000-0000000062a4', '00000000-0000-0000-0000-0000000062b1', '00000000-0000-0000-0000-0000000000f1', 70, 'cola', null, null);
alter table produccion.envasados enable trigger etiquetado_desde_orden;
insert into produccion.etiquetados (origen_entidad, origen_id, presentacion_id, cantidad, estado, fin) values
  ('envasado', '00000000-0000-0000-0000-0000000062a4', '00000000-0000-0000-0000-0000000000f1', 70, 'cancelado', now());
select produccion._rellenar_etiquetados();
insert into _tap (l) select is((select string_agg(v.id::text || ':' || coalesce((select count(*)::int || '/' || min(t.estado) || '/' || min(t.cantidad)
    from produccion.etiquetados t where t.origen_entidad = 'envasado' and t.origen_id = v.id), ''), ',' order by v.id)
  from produccion.envasados v where v.id::text like '00000000-0000-0000-0000-0000000062a%'),
  '00000000-0000-0000-0000-0000000062a1:1/cola/40,00000000-0000-0000-0000-0000000062a2:1/cola/50,'
  || '00000000-0000-0000-0000-0000000062a3:,00000000-0000-0000-0000-0000000062a4:1/cancelado/70',
  'relleno: cola y activo reciben 1 en cola; finalizado y con cancelado no');
insert into _tap (l) select is(produccion._rellenar_etiquetados(), 0, 'relleno otra vez: no crea nada');
insert into _tap (l) select is((select count(*)::int from produccion.envasados v
  where v.estado in ('cola', 'activo', 'pausado')
    and not exists (select 1 from produccion.etiquetados t where t.origen_entidad = 'envasado' and t.origen_id = v.id)), 0,
  'ningún envasado abierto queda sin etiquetado');
insert into _tap (l) select is((select is_nullable from information_schema.columns
  where table_schema = 'produccion' and table_name = 'etiquetados' and column_name = 'etiqueta_id'), 'YES', 'etiqueta_id es opcional');
insert into _tap (l) select is((select count(*)::int from produccion.fraccionados x
  where x.estado in ('cola', 'activo', 'pausado')
    and not exists (select 1 from produccion.etiquetados t where t.origen_entidad = 'fraccionado' and t.origen_id = x.id)), 0,
  'ningún fraccionado abierto queda sin etiquetado');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
