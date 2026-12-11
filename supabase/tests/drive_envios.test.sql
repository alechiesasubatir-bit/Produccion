-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- PDF a Google Drive (048): drive_envios (originales y finales), drive_tomar/listo/fallo/reintentar, drive_puede y RLS.
-- Documentos de prueba: D1 fórmula «L 48»; D2 envasado «L 48» (mixto: 2 envasados + 1 fraccionado);
-- D3 envasado con una cancelada; D4 envasado todo cancelado. EV6 es un envasado sin documento.
insert into _tap (l) select plan(28);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.documentos (id, tipo, lote, fecha, ruta) values
  ('00000000-0000-0000-0000-0000000048d1', 'formula',  'L 48', '2026-12-01', 'test/d1.pdf'),
  ('00000000-0000-0000-0000-0000000048d2', 'envasado', 'L 48', '2026-12-01', 'test/d2.pdf'),
  ('00000000-0000-0000-0000-0000000048d3', 'envasado', 'L 49', '2026-12-02', 'test/d3.pdf'),
  ('00000000-0000-0000-0000-0000000048d4', 'envasado', 'L 50', '2026-12-03', 'test/d4.pdf');

-- 1. originales
-- FB0: fabricación cerrada sin documento (de ella salen los envasados); FB1: fórmula del documento D1, en cola
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin, documento_id) values
  ('00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L48', 'finalizada', now(), now(), null),
  ('00000000-0000-0000-0000-0000000048b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L 48', 'cola', null, null, '00000000-0000-0000-0000-0000000048d1');
insert into _tap (l) select is((select carpeta || '|' || nombre || '|' || pendiente || '|' || version from produccion.drive_envios
  where clave = 'original:00000000-0000-0000-0000-0000000048d1:FABRICACION'),
  'FABRICACION|Fabricacion-L-48-2026-12-01.pdf|true|1', 'fórmula con documento: fila original FABRICACION pendiente');

insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, documento_id) values
  ('00000000-0000-0000-0000-0000000048e1', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', '00000000-0000-0000-0000-0000000048d2');
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado, documento_id) values
  ('00000000-0000-0000-0000-0000000048f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'cola', '00000000-0000-0000-0000-0000000048d2');
insert into _tap (l) select is((select string_agg(carpeta || '|' || nombre, ',' order by carpeta) from produccion.drive_envios
  where documento_id = '00000000-0000-0000-0000-0000000048d2' and clase = 'original'),
  'ENVASADO|Envasado-L-48-2026-12-01.pdf,FRACCIONADO|Envasado-L-48-2026-12-01.pdf', 'PDF mixto: dos originales, ENVASADO y FRACCIONADO, mismo nombre');

insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, documento_id) values
  ('00000000-0000-0000-0000-0000000048e2', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', '00000000-0000-0000-0000-0000000048d2');
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios
  where documento_id = '00000000-0000-0000-0000-0000000048d2' and clase = 'original'),
  2, 'segunda orden del mismo documento no duplica el original');

-- 2. final del documento: cuando terminan todas sus órdenes no canceladas
-- Rosa trabajó en EV1 (se corrige más abajo)
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad) values
  ('envasado', '00000000-0000-0000-0000-0000000048e1', '00000000-0000-0000-0000-0000000000e2', now(), now(), 10, 'u');
update produccion.envasados set estado = 'finalizado', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048e1';
update produccion.fraccionados set estado = 'finalizado', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048f1';
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d2'),
  0, 'sin final mientras quede una orden sin terminar');
update produccion.envasados set estado = 'finalizado', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048e2';
insert into _tap (l) select is((select carpeta || '|' || nombre || '|' || pendiente || '|' || version from produccion.drive_envios
  where clave = 'final:doc:00000000-0000-0000-0000-0000000048d2'),
  'TERMINADAS|Comprobante-Envasado-L-48-2026-12-01.pdf|true|1', 'al finalizar la última: final TERMINADAS pendiente, version 1');

insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, documento_id) values
  ('00000000-0000-0000-0000-0000000048e3', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', '00000000-0000-0000-0000-0000000048d3'),
  ('00000000-0000-0000-0000-0000000048e4', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', '00000000-0000-0000-0000-0000000048d3'),
  ('00000000-0000-0000-0000-0000000048e5', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', '00000000-0000-0000-0000-0000000048d4'),
  ('00000000-0000-0000-0000-0000000048e6', '00000000-0000-0000-0000-0000000048b0', '00000000-0000-0000-0000-0000000000f1', 10, 'cola', null);
update produccion.envasados set estado = 'cancelado' where id = '00000000-0000-0000-0000-0000000048e3';
update produccion.envasados set estado = 'finalizado', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048e4';
insert into _tap (l) select is((select nombre from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d3'),
  'Comprobante-Envasado-L-49-2026-12-02.pdf', 'una cancelada no impide el final');
update produccion.envasados set estado = 'cancelado' where id = '00000000-0000-0000-0000-0000000048e5';
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d4'),
  0, 'todas canceladas: sin final');
update produccion.envasados set estado = 'finalizado', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048e6';
insert into _tap (l) select is((select carpeta || '|' || pendiente || '|' || (documento_id is null) || '|' || entidad || '|' || entidad_id
  from produccion.drive_envios where clave = 'final:envasado:00000000-0000-0000-0000-0000000048e6'),
  'TERMINADAS|true|true|envasado|00000000-0000-0000-0000-0000000048e6', 'orden sin documento: final final:envasado:<id> al finalizar');

-- 3. toma, lease y versión (solo queda pendiente el final de D2)
update produccion.drive_envios set pendiente = false where clave <> 'final:doc:00000000-0000-0000-0000-0000000048d2';
create temp table _fin as select id from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d2';
grant select on _fin to public;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.r', produccion.drive_tomar()::text, true);
insert into _tap (l) select is(
  (select (current_setting('t.r')::jsonb->'envio'->>'id') || '|' || (current_setting('t.r')::jsonb->'envio'->>'carpeta') || '|'
          || (current_setting('t.r')::jsonb->'envio'->>'version') || '|' || (e.tomado_hasta > now())
   from produccion.drive_envios e where e.id = (select id from _fin)),
  (select id::text from _fin) || '|TERMINADAS|1|true', 'drive_tomar devuelve la fila y pone lease');
insert into _tap (l) select is(produccion.drive_tomar()->'envio', 'null'::jsonb, 'drive_tomar otra vez: no la devuelve (lease)');
select produccion.drive_listo((select id from _fin), 1, 'DRV-1', 'https://drive.test/1');
insert into _tap (l) select is((select pendiente || '|' || drive_id || '|' || drive_url || '|' || (tomado_hasta is null) || '|' || (subido_at is not null)
  from produccion.drive_envios where id = (select id from _fin)),
  'false|DRV-1|https://drive.test/1|true|true', 'drive_listo con la versión: pendiente false, guarda drive_id');

reset role;
update produccion.participaciones set cantidad_corregida = 9, motivo = 'test'
  where entidad = 'envasado' and entidad_id = '00000000-0000-0000-0000-0000000048e1';
set local role authenticated;
insert into _tap (l) select is((select pendiente || '|' || version from produccion.drive_envios where id = (select id from _fin)),
  'true|2', 'corrección (update de participaciones de una orden terminada): pendiente true, version 2');
select produccion.drive_listo((select id from _fin), 1, 'DRV-1b', 'https://drive.test/1b');
insert into _tap (l) select is((select pendiente || '|' || drive_id from produccion.drive_envios where id = (select id from _fin)),
  'true|DRV-1b', 'drive_listo con versión vieja: guarda drive_id pero sigue pendiente');

-- 4. reabrir y volver a finalizar
select produccion.drive_listo((select id from _fin), 2, 'DRV-1b', 'https://drive.test/1b');
reset role;
update produccion.envasados set estado = 'activo', fin = null where id = '00000000-0000-0000-0000-0000000048e2';
insert into _tap (l) select is((select pendiente || '|' || version from produccion.drive_envios where id = (select id from _fin)),
  'false|2', 'reabrir (envasado vuelve a activo): no marca');
update produccion.envasados set estado = 'finalizado', fin = now() where id = '00000000-0000-0000-0000-0000000048e2';
insert into _tap (l) select is((select pendiente || '|' || version || '|' || nombre from produccion.drive_envios where id = (select id from _fin)),
  'true|3|Comprobante-Envasado-L-48-2026-12-01.pdf', 'al volver a finalizar: marca');

-- 5. fallo y reintento
set local role authenticated;
insert into _tap (l) select is((produccion.drive_fallo((select id from _fin), 'Drive caído')->>'ok')::boolean, true, 'drive_fallo: ok');
insert into _tap (l) select is((select intentos || '|' || ultimo_error || '|' || (proximo_intento > now()) || '|'
    || (produccion.drive_tomar()->'envio' = 'null'::jsonb)
  from produccion.drive_envios where id = (select id from _fin)),
  '1|Drive caído|true|true', 'drive_fallo: intentos 1, error guardado, proximo_intento en el futuro, no se toma');
insert into _tap (l) select is((produccion.drive_reintentar((select id from _fin))->>'ok')::boolean, true, 'drive_reintentar: ok');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select set_config('t.r', produccion.drive_tomar()::text, true);
insert into _tap (l) select is(current_setting('t.r')::jsonb->'envio'->>'id', (select id::text from _fin), 'drive_reintentar: se puede tomar ya');
select set_config('t.l', produccion.drive_listo((select id from _fin), (current_setting('t.r')::jsonb->'envio'->>'version')::int,
  'DRV-1c', 'https://drive.test/1c')->>'ok', true);
insert into _tap (l) select is((select current_setting('t.l') || '|' || pendiente || '|' || intentos
  from produccion.drive_envios where id = (select id from _fin)),
  'true|false|0', 'encargada (U_ENC) toma y marca listo');

-- 6. permisos y errores
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(produccion.drive_tomar()->>'codigo', 'NO_AUTORIZADO', 'planta (U_TABLET) no toma: NO_AUTORIZADO');
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios), 0, 'planta no lee drive_envios (0 filas)');
select set_config('t.p3', produccion.drive_puede()::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select set_config('t.p2', produccion.drive_puede()::text, true);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select set_config('t.p1', produccion.drive_puede()::text, true);
insert into _tap (l) select is(current_setting('t.p1') || ',' || current_setting('t.p2') || ',' || current_setting('t.p3'),
  'true,true,false', 'drive_puede: true panel, true encargada, false planta');
insert into _tap (l) select is(produccion.drive_listo('00000000-0000-0000-0000-000000000000', 1, 'x', 'https://x')->>'codigo',
  'NO_ENCONTRADO', 'drive_listo con id inexistente: NO_ENCONTRADO');
insert into _tap (l) select is(produccion.drive_listo((select id from _fin), 1, 'x', 'javascript:alert(1)')->>'codigo',
  'DATOS_INVALIDOS', 'drive_listo con url que no es https: DATOS_INVALIDOS');
insert into _tap (l) select is(produccion.drive_fallo('00000000-0000-0000-0000-000000000000', 'x')->>'codigo',
  'NO_ENCONTRADO', 'drive_fallo con id inexistente: NO_ENCONTRADO');
reset role;

-- 7. corrección de MP en una fórmula terminada (la fila original no se vuelve a marcar)
update produccion.fabricaciones set estado = 'para_envasar', inicio = now(), fin = now() where id = '00000000-0000-0000-0000-0000000048b1';
insert into _tap (l) select is((select nombre || '|' || version from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d1'),
  'Comprobante-Fabricacion-L-48-2026-12-01.pdf|1', 'fórmula aprobada: final Comprobante-Fabricacion');
update produccion.fabricacion_mp set lote = 'L-TEST-2' where fabricacion_id = '00000000-0000-0000-0000-0000000048b1';
insert into _tap (l) select is((select (select version from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000048d1')
    || '|' || (select version from produccion.drive_envios where clave = 'original:00000000-0000-0000-0000-0000000048d1:FABRICACION')),
  '2|1', 'corrección de MP: re-marca el final, el original no');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
