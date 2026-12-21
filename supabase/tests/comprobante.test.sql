-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i). Requiere 034.
-- Comprobante de Producción (034): documentos, vínculos y tanque limpio obligatorio.
insert into _tap (l) select plan(11);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

-- este test prueba la verificación: sin el atajo de _fixtures.sql
drop trigger _test_tanque_limpio on produccion.fabricaciones;
insert into produccion.fabricaciones (id, tanque_id, producto_id, litros) values
  ('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 800);

-- 1. documentos: el panel los crea; la tablet no los ve
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select lives_ok(
  $q$insert into produccion.documentos (id, tipo, lote, fecha, ruta)
     values ('00000000-0000-0000-0000-0000000006d1', 'formula', '17702', '2026-10-21', 'originales/00000000-0000-0000-0000-0000000006d1.pdf')$q$,
  'el panel registra un documento');

-- 2. las altas desde documento guardan documento y bloque
select produccion.crear_fabricacion_formula(
  jsonb_build_object('producto_id', '00000000-0000-0000-0000-0000000000d1', 'litros', 300, 'lote', 'LOTE-034',
                     'fecha_formula', '2026-12-01', 'documento_id', '00000000-0000-0000-0000-0000000006d1', 'documento_bloque', 1),
  '[]'::jsonb);
insert into _tap (l) select is(
  (select documento_id::text || '/' || documento_bloque from produccion.fabricaciones where lote = 'LOTE-034'),
  '00000000-0000-0000-0000-0000000006d1/1', 'crear_fabricacion_formula guarda documento y bloque');
select produccion.crear_envasado_documento(
  jsonb_build_object('granel_id', '00000000-0000-0000-0000-0000000000d1', 'presentacion_id', '00000000-0000-0000-0000-0000000000f1',
                     'cantidad', 10, 'lote', 'ENV-034', 'codigo', '900301', 'descripcion', 'Prueba x 5 L',
                     'documento_id', '00000000-0000-0000-0000-0000000006d1', 'documento_bloque', 2),
  '[]'::jsonb);
insert into _tap (l) select is(
  (select documento_bloque from produccion.envasados where lote = 'ENV-034'),
  2, 'crear_envasado_documento guarda el bloque');

-- 3. tanque limpio
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is(
  (select count(*)::int from produccion.documentos),
  0, 'la tablet no ve los documentos');
insert into _tap (l) select is(
  produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000006b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TANQUE_SIN_VERIFICAR', 'sin verificar el tanque limpio no se inicia');
insert into _tap (l) select is(
  produccion.verificar_tanque_limpio('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-0000000000e2')->>'codigo',
  'ROL_NO_PERMITIDO', 'una operaria no verifica el tanque');
insert into _tap (l) select is(
  (produccion.verificar_tanque_limpio('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'la fabricante verifica el tanque limpio');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000006b1', 'iniciar', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'verificado, se inicia');
insert into _tap (l) select is(
  produccion.verificar_tanque_limpio('00000000-0000-0000-0000-0000000006b1', '00000000-0000-0000-0000-0000000000e1')->>'codigo',
  'TRANSICION_INVALIDA', 'una fabricación ya iniciada no se vuelve a verificar');
select produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000006b1', 'pausar', '00000000-0000-0000-0000-0000000000e1', p_motivo => 'test');
insert into _tap (l) select is(
  (produccion.accion('fabricacion', '00000000-0000-0000-0000-0000000006b1', 'reanudar', '00000000-0000-0000-0000-0000000000e1')->>'ok')::boolean,
  true, 'pausar y reanudar no vuelven a pedir la verificación');
reset role;
insert into _tap (l) select is(
  (select tanque_limpio_nombre from produccion.v_historial where id = '00000000-0000-0000-0000-0000000006b1'),
  'Laura Paz', 'v_historial trae quién verificó el tanque');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
