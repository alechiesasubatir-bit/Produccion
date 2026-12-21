-- Ejecutar: begin; + 065 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Una operaria puede envasar o fraccionar y etiquetar a la vez (spec 2026-12-18-etiquetado-design.md). La espera
-- va por carril (057), y la ocupación también (065): a un envasado/fraccionado solo lo frena otro envasado o
-- fraccionado activo; a un etiquetado, solo otro etiquetado activo.
-- Rosa Díaz (E2) etiqueta ET (activo) y está asignada al envasado EV (en cola).
insert into _tap (l) select plan(9);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L65', 'para_envasar', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000065e1', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-0000000000f1', 10, 'cola'),
  ('00000000-0000-0000-0000-0000000065e2', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-0000000000f1', 10, 'activo');
insert into produccion.etiquetados (id, origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad, estado) values
  ('00000000-0000-0000-0000-0000000065c1', 'envasado', '00000000-0000-0000-0000-0000000065e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10, 'activo'),
  ('00000000-0000-0000-0000-0000000065c2', 'envasado', '00000000-0000-0000-0000-0000000065e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 10, 'cola');
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('etiquetado', '00000000-0000-0000-0000-0000000065c1', '00000000-0000-0000-0000-0000000000e2', now() - interval '10 minutes');
insert into produccion.asignaciones (entidad, entidad_id, empleado_id) values
  ('envasado',   '00000000-0000-0000-0000-0000000065e1', '00000000-0000-0000-0000-0000000000e2'),
  ('etiquetado', '00000000-0000-0000-0000-0000000065c2', '00000000-0000-0000-0000-0000000000e2');

insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2', 'envasado'), null,
  'etiquetando, está libre para un envasado');
insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2', 'fraccionado'), null,
  'y para un fraccionado');
insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2', 'etiquetado'), 'Etiquetado de Lavandina-test 5L-test',
  'para otro etiquetado sigue ocupada en el suyo');
insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2'), 'Etiquetado de Lavandina-test 5L-test',
  'sin carril: cualquier orden activa (como antes)');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is(
  (select asignadas->0->>'ocupada_en' from produccion.v_flujo where id = '00000000-0000-0000-0000-0000000065e1'), null,
  'v_flujo: el envasado no la espera por el etiquetado');
insert into _tap (l) select is(
  (select asignadas->0->>'ocupada_en' from produccion.v_etiquetados where id = '00000000-0000-0000-0000-0000000065c2'),
  'Etiquetado de Lavandina-test 5L-test', 'v_etiquetados: el otro etiquetado sí la espera');
reset role;

-- entra al envasado EV2 (activo): para envasados la ocupa ese, para etiquetados sigue el etiquetado
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde) values
  ('envasado', '00000000-0000-0000-0000-0000000065e2', '00000000-0000-0000-0000-0000000000e2', now());
insert into _tap (l) select is(produccion._ocupada_en('00000000-0000-0000-0000-0000000000e2', 'envasado'), 'Lavandina-test 5L-test',
  'envasando, está ocupada para otro envasado');

-- aviso «quedó libre»: con el etiquetado abierto, el envasado EV igual la cuenta libre
delete from produccion.participaciones where entidad = 'envasado' and entidad_id = '00000000-0000-0000-0000-0000000065e2';
select produccion._revisar_alerta_libre('envasado', '00000000-0000-0000-0000-0000000065e1', true);
insert into _tap (l) select is(
  (select count(*)::int from produccion.alertas where tipo = 'operaria_libre' and entidad_id = '00000000-0000-0000-0000-0000000065e1'),
  1, 'aviso «Rosa quedó libre» para el envasado aunque esté etiquetando');

insert into _tap (l) select is(
  (select count(*)::int from pg_proc where proname = '_ocupada_en' and pronamespace = 'produccion'::regnamespace),
  1, 'una sola _ocupada_en()');
