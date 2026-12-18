-- Ejecutar: begin; + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Etiquetas de pallet a Drive (052): fila etiqueta al declarar, subcarpeta del día, re-subida al corregir unidades.
insert into _tap (l) select plan(9);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000052b0', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'F52', 'finalizada', now(), now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, estado, lote) values
  ('00000000-0000-0000-0000-0000000052e1', '00000000-0000-0000-0000-0000000052b0', '00000000-0000-0000-0000-0000000000f1', 100, 'activo', 'L 52');
-- 23:30 del 17/12 en Montevideo (02:30 UTC del 18)
insert into produccion.pallets (id, entidad, entidad_id, numero, unidades, declarado_at) values
  ('00000000-0000-0000-0000-0000000052a1', 'envasado', '00000000-0000-0000-0000-0000000052e1', 1, 40, '2026-12-18 02:30:00+00');

insert into _tap (l) select is((select clase || '|' || carpeta || '|' || subcarpeta || '|' || nombre || '|' || pendiente || '|' || version
  from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  'etiqueta|ETIQUETAS|2026-12-17|Etiqueta-Pallet-L-52-N1.pdf|true|1', 'al declarar: etiqueta pendiente en ETIQUETAS / día de Montevideo');
insert into _tap (l) select is((select pallet_id::text from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  '00000000-0000-0000-0000-0000000052a1', 'guarda el pallet');

-- en la base real puede haber otras pendientes: se apartan para que drive_tomar tome esta
update produccion.drive_envios set proximo_intento = now() + interval '1 day' where clave <> 'etiqueta:00000000-0000-0000-0000-0000000052a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((select (produccion.drive_tomar()->'envio')->>'subcarpeta'), '2026-12-17', 'drive_tomar devuelve la subcarpeta');
reset role;
insert into _tap (l) select is((select tomado_hasta is not null from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  true, 'y la toma');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select produccion.drive_listo((select id from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'), 1, 'X1', 'https://drive.google.com/x');
reset role;
insert into _tap (l) select is((select pendiente from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  false, 'subida: deja de estar pendiente');

update produccion.pallets set retirado_at = now() where id = '00000000-0000-0000-0000-0000000052a1';
insert into _tap (l) select is((select pendiente::text || version from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  'false1', 'retirar el pallet no la vuelve a subir');

update produccion.pallets set unidades = 45 where id = '00000000-0000-0000-0000-0000000052a1';
insert into _tap (l) select is((select pendiente::text || version || '|' || drive_id from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  'true2|X1', 'corregir unidades: pendiente otra vez, mismo archivo');

insert into _tap (l) select throws_ok($$insert into produccion.drive_envios (clave, clase, carpeta, nombre) values ('x', 'etiqueta', 'ETIQUETAS', 'x.pdf')$$,
  '23514', null, 'una etiqueta sin pallet ni día no entra');

delete from produccion.pallets where id = '00000000-0000-0000-0000-0000000052a1';
insert into _tap (l) select is((select count(*)::int from produccion.drive_envios where clave = 'etiqueta:00000000-0000-0000-0000-0000000052a1'),
  0, 'si se borra el pallet, se borra la fila');

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
