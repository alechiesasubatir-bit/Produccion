-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Nombre del comprobante final en Drive (049): las órdenes sin PDF llevan el producto entre el tipo y el lote;
-- las de un documento quedan como en la 048.
insert into _tap (l) select plan(4);

-- FB0: fabricación cerrada sin documento (de ella salen los envasados)
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000049b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L49', 'finalizada', '2026-12-05 15:00+00', now());
insert into _tap (l) select is((select nombre from produccion.drive_envios where clave = 'final:fabricacion:00000000-0000-0000-0000-0000000049b0'),
  'Comprobante-Fabricacion-Lavandina-test-L49-2026-12-05.pdf', 'fabricación sin PDF: lleva el producto');

-- envasado suelto con descripción del artículo (trae la presentación)
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin, descripcion) values
  ('00000000-0000-0000-0000-0000000049e1', '00000000-0000-0000-0000-0000000049b0', '00000000-0000-0000-0000-0000000000f1', 10, 'finalizado',
   '2026-12-05 15:00+00', now(), 'Lavandina Test x 1.5 L');
insert into _tap (l) select is((select nombre from produccion.drive_envios where clave = 'final:envasado:00000000-0000-0000-0000-0000000049e1'),
  'Comprobante-Envasado-Lavandina-Test-x-1-5-L-L49-2026-12-05.pdf', 'envasado sin PDF: la descripción del artículo');

-- fraccionado suelto sin descripción: producto + presentación
insert into produccion.fraccionados (id, tipo, producto_id, presentacion_id, cantidad, estado, inicio, fin, lote) values
  ('00000000-0000-0000-0000-0000000049f1', 'otro', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 5, 'finalizado',
   '2026-12-05 15:00+00', now(), 'F49');
insert into _tap (l) select is((select nombre from produccion.drive_envios where clave = 'final:fraccionado:00000000-0000-0000-0000-0000000049f1'),
  'Comprobante-Fraccionado-Lavandina-test-5L-test-F49-2026-12-05.pdf', 'fraccionado sin PDF ni descripción: producto y presentación');

-- con documento: sin producto (como en la 048)
insert into produccion.documentos (id, tipo, lote, fecha, ruta) values
  ('00000000-0000-0000-0000-0000000049d1', 'envasado', 'L 49', '2026-12-01', 'test/d49.pdf');
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, inicio, fin, descripcion, documento_id) values
  ('00000000-0000-0000-0000-0000000049e2', '00000000-0000-0000-0000-0000000049b0', '00000000-0000-0000-0000-0000000000f1', 10, 'finalizado',
   '2026-12-05 15:00+00', now(), 'Lavandina Test x 1.5 L', '00000000-0000-0000-0000-0000000049d1');
insert into _tap (l) select is((select nombre from produccion.drive_envios where clave = 'final:doc:00000000-0000-0000-0000-0000000049d1'),
  'Comprobante-Envasado-L-49-2026-12-01.pdf', 'con documento: sin producto, como antes');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
