-- 027: v_historial.producto_tipo y v_flujo.peso_presentacion.
-- Ejecutar: begin; + 026 + 027 + _fixtures.sql + este archivo.
insert into _tap (l) select plan(10);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

update produccion.pausas_generales set fin = now() where fin is null;
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, estado, inicio) values
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'para_envasar', now() - interval '5 hours');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-000000000411', '00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-0000000000f1', 20, 'cola');

insert into _tap (l) select has_column('produccion', 'v_historial', 'producto_tipo', 'v_historial.producto_tipo existe');
insert into _tap (l) select is(
  (select attnum from pg_attribute where attrelid = 'produccion.v_historial'::regclass and attname = 'producto_tipo')::int,
  (select max(attnum) from pg_attribute where attrelid = 'produccion.v_historial'::regclass and attnum > 0 and not attisdropped)::int,
  'producto_tipo es la última columna de v_historial');
insert into _tap (l) select is(
  (select producto_tipo from produccion.v_historial where entidad = 'fabricacion' and id = '00000000-0000-0000-0000-000000000401'),
  'liquido', 'v_historial: la fabricación de Lavandina-test es liquido');
insert into _tap (l) select is(
  (select producto_tipo from produccion.v_historial where entidad = 'envasado' and id = '00000000-0000-0000-0000-000000000411'),
  'liquido', 'v_historial: el envasado de Lavandina-test es liquido');
insert into _tap (l) select has_column('produccion', 'v_flujo', 'peso_presentacion', 'v_flujo.peso_presentacion existe');
insert into _tap (l) select is(
  (select attnum from pg_attribute where attrelid = 'produccion.v_flujo'::regclass and attname = 'peso_presentacion')::int,
  (select max(attnum) from pg_attribute where attrelid = 'produccion.v_flujo'::regclass and attnum > 0 and not attisdropped)::int,
  'peso_presentacion es la última columna de v_flujo');
insert into _tap (l) select is(
  (select peso_presentacion from produccion.v_flujo where entidad = 'fabricacion' and id = '00000000-0000-0000-0000-000000000401'),
  null::numeric, 'v_flujo: la fabricación no trae peso_presentacion');
insert into _tap (l) select is(
  (select peso_presentacion from produccion.v_flujo where entidad = 'envasado' and id = '00000000-0000-0000-0000-000000000411'),
  5::numeric, 'v_flujo: el envasado de 5L-test trae peso_presentacion 5');
insert into _tap (l) select ok(
  (select 'security_invoker=true' = any(reloptions) from pg_class where oid = 'produccion.v_historial'::regclass),
  'v_historial sigue con security_invoker');
insert into _tap (l) select ok(
  (select 'security_invoker=true' = any(reloptions) from pg_class where oid = 'produccion.v_flujo'::regclass),
  'v_flujo sigue con security_invoker');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
