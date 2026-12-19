-- Ejecutar: begin; + 058 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- v_historial con etiquetados y pausas (058).
-- Envasado EV (L58 / LDOC58) con una pausa de 10 min; etiquetado ET finalizado (pausa cerrada por finalizar);
-- etiquetado ET2 pausado (pausa abierta).
insert into _tap (l) select plan(14);

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000058b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L58', 'para_envasar', now() - interval '4 hours', now() - interval '3 hours');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000058e1', '00000000-0000-0000-0000-0000000058b1', '00000000-0000-0000-0000-0000000000f1', 100, 'LDOC58', 'finalizado', now() - interval '2 hours', now() - interval '1 hour');
insert into produccion.etiquetados (id, origen_entidad, origen_id, etiqueta_id, presentacion_id, cantidad, estado, operaria_id, inicio, fin) values
  ('00000000-0000-0000-0000-0000000058c1', 'envasado', '00000000-0000-0000-0000-0000000058e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 100,
   'finalizado', '00000000-0000-0000-0000-0000000000e2', now() - interval '50 minutes', now() - interval '10 minutes'),
  ('00000000-0000-0000-0000-0000000058c2', 'envasado', '00000000-0000-0000-0000-0000000058e1', '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1', 50,
   'pausado', '00000000-0000-0000-0000-0000000000e5', now() - interval '20 minutes', null);
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad) values
  ('etiquetado', '00000000-0000-0000-0000-0000000058c1', '00000000-0000-0000-0000-0000000000e2', now() - interval '50 minutes', now() - interval '10 minutes', 100, 'u');
insert into produccion.eventos (entidad, entidad_id, accion, at) values
  ('envasado',   '00000000-0000-0000-0000-0000000058e1', 'iniciar',   now() - interval '120 minutes'),
  ('envasado',   '00000000-0000-0000-0000-0000000058e1', 'pausar',    now() - interval '90 minutes'),
  ('envasado',   '00000000-0000-0000-0000-0000000058e1', 'reanudar',  now() - interval '80 minutes'),
  ('envasado',   '00000000-0000-0000-0000-0000000058e1', 'finalizar', now() - interval '60 minutes'),
  ('etiquetado', '00000000-0000-0000-0000-0000000058c1', 'iniciar',   now() - interval '50 minutes'),
  ('etiquetado', '00000000-0000-0000-0000-0000000058c1', 'pausar',    now() - interval '30 minutes'),
  ('etiquetado', '00000000-0000-0000-0000-0000000058c1', 'finalizar', now() - interval '10 minutes'),
  ('etiquetado', '00000000-0000-0000-0000-0000000058c2', 'iniciar',   now() - interval '20 minutes'),
  ('etiquetado', '00000000-0000-0000-0000-0000000058c2', 'pausar',    now() - interval '5 minutes');

do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- etiquetado finalizado
insert into _tap (l) select is((select count(*)::int from produccion.v_historial
  where entidad = 'etiquetado' and id = '00000000-0000-0000-0000-0000000058c1'), 1, 'el etiquetado finalizado aparece con entidad etiquetado');
insert into _tap (l) select is((select estado || '|' || lote || '|' || lote_doc || '|' || tanque_codigo from produccion.v_historial
  where id = '00000000-0000-0000-0000-0000000058c1'), 'finalizado|L58|LDOC58|T-TEST', 'estado y lote/tanque del envasado de origen');
insert into _tap (l) select is((select producto || '|' || presentacion || '|' || etiqueta || '|' || producto_tipo from produccion.v_historial
  where id = '00000000-0000-0000-0000-0000000058c1'), 'Lavandina-test|5L-test|Etiqueta-test|liquido', 'producto, presentación, etiqueta y tipo');
insert into _tap (l) select is((select cantidad from produccion.v_historial where id = '00000000-0000-0000-0000-0000000058c1'), 100, 'cantidad del etiquetado');
insert into _tap (l) select ok((select litros is null and litros_equiv is null from produccion.v_historial
  where id = '00000000-0000-0000-0000-0000000058c1'), 'el etiquetado no suma litros');
insert into _tap (l) select is((select operaria_1_nombre from produccion.v_historial where id = '00000000-0000-0000-0000-0000000058c1'), 'Rosa Díaz', 'operaria del etiquetado');
insert into _tap (l) select is((select (participaciones->0->>'nombre') || '|' || (participaciones->0->>'cantidad') || '|' || (participaciones->0->>'unidad')
  || '|' || jsonb_array_length(participaciones) from produccion.v_historial where id = '00000000-0000-0000-0000-0000000058c1'),
  'Rosa Díaz|100|u|1', 'participaciones del etiquetado');
insert into _tap (l) select is((select round(min_brutos) || '|' || round(min_pausa) || '|' || round(min_efectivos) from produccion.v_historial
  where id = '00000000-0000-0000-0000-0000000058c1'), '40|20|20', 'tiempos de v_tiempos_efectivos');

-- pausas
insert into _tap (l) select is((select jsonb_array_length(pausas) from produccion.v_historial
  where entidad = 'envasado' and id = '00000000-0000-0000-0000-0000000058e1'), 1, 'el envasado trae una pausa');
insert into _tap (l) select is((select round(extract(epoch from (pausas->0->>'hasta')::timestamptz - (pausas->0->>'desde')::timestamptz) / 60)
  from produccion.v_historial where entidad = 'envasado' and id = '00000000-0000-0000-0000-0000000058e1'), 10::numeric, 'la pausa del envasado dura 10 min');
insert into _tap (l) select is((select round(extract(epoch from now() - (pausas->0->>'hasta')::timestamptz) / 60)
  from produccion.v_historial where id = '00000000-0000-0000-0000-0000000058c1'), 10::numeric, 'la pausa del etiquetado la cierra el finalizar');
insert into _tap (l) select is((select (pausas->0->'hasta') = 'null'::jsonb and jsonb_array_length(pausas) = 1
  from produccion.v_historial where id = '00000000-0000-0000-0000-0000000058c2'), true, 'pausa abierta: hasta nulo');
insert into _tap (l) select is((select pausas from produccion.v_historial
  where entidad = 'fabricacion' and id = '00000000-0000-0000-0000-0000000058b1'), '[]'::jsonb, 'sin pausas: lista vacía');
reset role;

-- columnas: pausas al final
insert into _tap (l) select is((select attname::text from pg_attribute where attrelid = 'produccion.v_historial'::regclass
  and attnum > 0 order by attnum desc limit 1), 'pausas', 'pausas es la última columna');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
