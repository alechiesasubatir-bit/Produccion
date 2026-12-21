-- Ejecutar: begin; + 053 + 054 + 055 + 056 + _fixtures.sql + este archivo (execute_sql no soporta \i).
-- Vista v_etiquetados (056).
insert into _tap (l) select plan(10);
do $$ declare r record; begin
  for r in select relname from pg_class where relnamespace = pg_my_temp_schema() and relkind in ('r', 'S') loop
    execute format('grant all on pg_temp.%I to public', r.relname);
  end loop;
end $$;

insert into produccion.fabricaciones (id, tanque_id, producto_id, litros, lote, estado, inicio, fin) values
  ('00000000-0000-0000-0000-0000000056b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 1000, 'L56', 'para_envasar', now() - interval '2 hours', now());
insert into produccion.envasados (id, fabricacion_id, presentacion_id, cantidad, etiqueta_id, lote, estado) values
  ('00000000-0000-0000-0000-0000000056e1', '00000000-0000-0000-0000-0000000056b1', '00000000-0000-0000-0000-0000000000f1', 100, '00000000-0000-0000-0000-0000000000e7', 'LDOC56', 'cola'),
  ('00000000-0000-0000-0000-0000000056e2', '00000000-0000-0000-0000-0000000056b1', '00000000-0000-0000-0000-0000000000f1', 100, '00000000-0000-0000-0000-0000000000e7', null, 'cola'),
  ('00000000-0000-0000-0000-0000000056e3', '00000000-0000-0000-0000-0000000056b1', '00000000-0000-0000-0000-0000000000f1', 100, '00000000-0000-0000-0000-0000000000e7', null, 'cola');

-- e1: activo con una participación cerrada de 30 u y una abierta
update produccion.etiquetados set estado = 'activo', inicio = now() - interval '1 hour' where origen_id = '00000000-0000-0000-0000-0000000056e1';
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde, hasta, cantidad, unidad)
select 'etiquetado', id, '00000000-0000-0000-0000-0000000000e1', now() - interval '50 minutes', now() - interval '20 minutes', 30, 'u'
from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000056e1';
insert into produccion.participaciones (entidad, entidad_id, empleado_id, desde)
select 'etiquetado', id, '00000000-0000-0000-0000-0000000000e2', now() - interval '10 minutes'
from produccion.etiquetados where origen_id = '00000000-0000-0000-0000-0000000056e1';
-- e2: finalizado hace 3 días; e3: cancelado
update produccion.etiquetados set estado = 'finalizado', fin = now() - interval '3 days' where origen_id = '00000000-0000-0000-0000-0000000056e2';
update produccion.etiquetados set estado = 'cancelado', fin = now() where origen_id = '00000000-0000-0000-0000-0000000056e3';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 1, 'solo el activo: ni el finalizado viejo ni el cancelado');
insert into _tap (l) select is((select hecho from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 30::numeric, 'hecho = 30 (solo participaciones cerradas)');
insert into _tap (l) select is((select corriendo from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), true, 'corriendo');
insert into _tap (l) select is((select jsonb_array_length(operarias) from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 1, 'una operaria abierta');
insert into _tap (l) select is((select jsonb_array_length(participaciones) from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 2, 'dos participaciones en el detalle');
insert into _tap (l) select is((select lote from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 'LDOC56', 'lote del envasado de origen');
insert into _tap (l) select is((select etiqueta || '|' || producto || '|' || presentacion from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 'Etiqueta-test|Lavandina-test|5L-test', 'etiqueta, producto y presentación');
insert into _tap (l) select ok((select count(*) from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%' and (min_efectivos is null or min_efectivos >= 0)) = 1, 'min_efectivos es nulo o no negativo');
insert into _tap (l) select is((select jsonb_typeof(asignadas) from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 'array', 'asignadas es un array');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
insert into _tap (l) select is((select count(*)::int from produccion.v_etiquetados where origen_id::text like '00000000-0000-0000-0000-0000000056e%'), 0, 'la planta no ve etiquetados (RLS)');
reset role;

insert into _tap (l) select * from finish();
select l from _tap order by n;
rollback;
